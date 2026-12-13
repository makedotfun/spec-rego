// L035-type-check: the `functions` and `types` compile stages (DESIGN.md "Compile stages").
// checkFunctions reports a call of an undefined function. checkTypes infers every rule's and
// function's type, then checks each call against its declaration or inferred signature and each
// ref against the type it indexes, reporting rego_type_error as OPA v1.23.0 does. Input and base
// data are `any`: only what the program itself defines can be known to be wrong.

import { onStageError } from '../core/compile.js';
import { CODES, RegoError } from '../core/errors.js';
import { defineStage } from '../core/registry.js';
import { refPathText } from '../core/text.js';
import { isNumber, keyOf } from '../core/value.js';
import { checkFunctions, dottedName, orderedModules, ruleAt, walkCalls } from './type-check/functions.js';
import { bindPattern, inferBody, inferTerm } from './type-check/infer.js';
import { paramConstraints, patternType } from './type-check/params.js';
import {
  ANY, NEVER, dynamicObject, isAny, scalar, setOf, staticObject, unionOf,
} from './type-check/subtype.js';

const segKey = (v) => (isNumber(v) ? `n:${v.text}` : keyOf(v));
const pathKey = (path) => path.map(segKey).join('/');

function nodeAt(tree, path) {
  let node = tree;
  for (const seg of path) {
    if (node === undefined) return undefined;
    node = node.children.get(segKey(seg));
  }
  return node;
}

// The types of every rule set and function signature, computed to a fixed point: a rule may read
// another defined below it, and a function's result may depend on a rule that calls it.
class Checker {
  constructor(program) {
    this.program = program;
    this.tree = program.tree;
    this.ruleTypes = new Map();
    this.signatures = new Map();
    this.ctx = {
      errors: null,
      deferred: [],
      dataType: (path) => this.dataType(path),
      functionSig: (path) => this.functionSig(path),
      pathName: (path) => refPathText(path),
    };
  }

  functionSig(path) {
    return this.signatures.get(pathKey(path)) ?? { params: [], result: ANY };
  }

  // The type at a data path and the segments past it: the deepest rule set on the path gives its
  // type, a package gives the object of its children, anything else is `any` (base data).
  dataType(path) {
    let node = this.tree;
    let i = 0;
    while (i < path.length && path[i].kind === 'Scalar') {
      const child = node.children.get(segKey(path[i].value));
      if (child === undefined) break;
      node = child;
      i += 1;
      if (node.rules !== null) {
        const type = this.ruleTypes.get(pathKey(node.path)) ?? ANY;
        // A rule defined as set() alone has type any as a value, yet indexing it is an
        // undefined ref: index it as the empty set it is.
        const defs = node.rules.rules;
        const emptySet = node.rules.kind === 'complete' && defs.length === 1
          && defs[0].value?.kind === 'SetTerm' && defs[0].value.items.length === 0;
        return { type, rest: path.slice(i), indexAs: emptySet ? setOf(NEVER) : undefined };
      }
    }
    if (i === 0) return { type: ANY, rest: [] };
    return { type: this.extentType(node), rest: path.slice(i) };
  }

  extentType(node) {
    const fields = [];
    for (const child of node.children.values()) {
      if (typeof child.key !== 'string') continue;
      const type = child.rules !== null
        ? this.ruleTypes.get(pathKey(child.path)) ?? ANY
        : this.extentType(child);
      fields.push({ key: child.key, value: type });
    }
    return fields.length > 0 ? { ...staticObject(fields), dynamic: { key: scalar('string'), value: ANY } } : ANY;
  }

  ruleEnv(rule, params) {
    const env = new Map();
    (rule.args ?? []).forEach((arg, i) => bindPattern(arg, params?.[i] ?? ANY, env));
    return env;
  }

  // One definition's contribution: its value type under its body's bindings, else chain included.
  definitionType(rule, params) {
    const env = this.ruleEnv(rule, params);
    inferBody(this.ctx, rule.body, env);
    const own = rule.value === null ? scalar('boolean') : inferTerm(this.ctx, rule.value, env);
    if (rule.key) inferTerm(this.ctx, rule.key, env);
    return rule.else ? unionOf([own, this.definitionType(rule.else, params)]) : own;
  }

  computeRuleSet(rs) {
    const key = pathKey(rs.path);
    const defs = [...rs.rules, ...(rs.default ? [rs.default] : [])];
    if (rs.kind === 'function') {
      const arity = defs[0]?.args?.length ?? 0;
      const constrained = paramConstraints(this.ctx, this.signatures, pathKey, defs, arity);
      const params = constrained.map((type, i) => {
        const pattern = unionOf(defs.map((rule) => patternType(this.ctx, rule.args?.[i])));
        return isAny(pattern) ? type : pattern;
      });
      const result = unionOf(defs.map((rule) => this.definitionType(rule, params)));
      this.signatures.set(key, { params, result });
      this.ruleTypes.set(key, result);
    } else if (rs.kind === 'set') {
      const elems = unionOf(defs.map((rule) => {
        const env = this.ruleEnv(rule);
        inferBody(this.ctx, rule.body, env);
        return inferTerm(this.ctx, rule.key ?? rule.value, env);
      }));
      this.ruleTypes.set(key, setOf(elems));
    } else if (rs.kind === 'object') {
      const keys = unionOf(defs.map((rule) => {
        const env = this.ruleEnv(rule);
        inferBody(this.ctx, rule.body, env);
        return rule.key ? inferTerm(this.ctx, rule.key, env) : scalar('string');
      }));
      const values = unionOf(defs.map((rule) => this.definitionType(rule)));
      this.ruleTypes.set(key, dynamicObject(keys, values));
    } else {
      // A complete rule defined as set() alone has type any in OPA, not set[any].
      const emptySet = defs.length === 1 && defs[0].value?.kind === 'SetTerm'
        && defs[0].value.items.length === 0;
      this.ruleTypes.set(key, emptySet ? ANY : unionOf(defs.map((rule) => this.definitionType(rule))));
    }
  }

  computeTypes() {
    const sets = [];
    const collect = (node) => {
      if (node.rules !== null) sets.push(node.rules);
      for (const child of node.children.values()) collect(child);
    };
    collect(this.tree);
    for (let round = 0; round < 4; round += 1) {
      for (const rs of sets) this.computeRuleSet(rs);
    }
    return sets;
  }

  checkRule(rule) {
    const env = this.ruleEnv(rule);
    inferBody(this.ctx, rule.body, env);
    if (rule.key) inferTerm(this.ctx, rule.key, env);
    if (rule.value) inferTerm(this.ctx, rule.value, env);
    for (const seg of rule.ref.path) inferTerm(this.ctx, seg, env);
    if (rule.else) this.checkRule(rule.else);
  }

  run() {
    this.computeTypes();
    const errors = [];
    this.ctx.errors = errors;
    for (const mod of orderedModules(this.program)) {
      for (const rule of mod.rules) {
        this.ctx.deferred = [];
        this.checkRule(rule);
        errors.push(...this.ctx.deferred);
      }
    }
    this.ctx.deferred = [];
    inferBody(this.ctx, this.program.query, new Map());
    errors.push(...this.ctx.deferred);
    if (errors.length > 0) throw new RegoError(errors);
  }
}

/** The `types` stage: calls against their declarations, refs against the types they index. */
export function checkTypes(program) {
  new Checker(program).run();
}

defineStage('functions', checkFunctions);
defineStage('types', checkTypes);

// The modules stage reports a one-argument arity error in the plural and a called rule as an
// undefined function; OPA's wording for both is this leaf's to give.
onStageError((name, error, program) => {
  if (name !== 'modules' || error?.code !== CODES.type || !Array.isArray(error.errors)) return;
  let changed = false;
  const errors = error.errors.map((e) => {
    const arity = e.message.replace(/has arity (\d+), got 1 arguments$/, 'has arity $1, got 1 argument');
    if (arity !== e.message) {
      changed = true;
      return { code: e.code, message: arity };
    }
    const undef = /^undefined function (\S+)$/.exec(e.message);
    if (undef) {
      const rs = ruleAt(program.tree, undef[1]);
      if (rs !== null && rs !== undefined && rs.kind !== 'function') {
        let n = 1;
        const find = (node) => {
          if (node.target === null && dottedName(node.fn) === undef[1]) n = node.args.length;
        };
        for (const mod of program.modules) for (const rule of mod.rules) walkCalls(rule, find);
        walkCalls(program.query, find);
        changed = true;
        return {
          code: e.code,
          message: `function ${undef[1]} has arity 0, got ${n} argument${n === 1 ? '' : 's'}`,
        };
      }
    }
    return e;
  });
  if (changed) throw new RegoError(errors);
});
