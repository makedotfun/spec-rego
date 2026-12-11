// L035-type-check: the `functions` and `types` compile stages (DESIGN.md "Compile stages").
// checkFunctions reports a call of an undefined function. checkTypes infers every rule's and
// function's type (a function's parameters from the declared arguments its body passes them to),
// then checks each call against the catalogue declaration or the inferred signature, each ref
// against the type it indexes, and reports rego_type_error as OPA v1.23.0 does. Input and base
// data are `any`: only what the program itself defines can be known to be wrong.

import { catalogueEntry } from '../core/catalogue.js';
import { CODES, RegoError } from '../core/errors.js';
import { defineStage } from '../core/registry.js';
import { refPathText } from '../core/text.js';
import { compareStrings, isNumber, keyOf } from '../core/value.js';
import { bindPattern, inferBody, inferTerm } from './type-check/infer.js';
import { ANY, dynamicObject, isAny, scalar, setOf, staticObject, unionOf } from './type-check/subtype.js';

const segKey = (v) => (isNumber(v) ? `n:${v.text}` : keyOf(v));
const pathKey = (path) => path.map(segKey).join('/');

function orderedModules(program) {
  return program.modules
    .map((mod, idx) => ({ mod, name: `module-${idx}.rego` }))
    .sort((a, b) => compareStrings(a.name, b.name))
    .map((entry) => entry.mod);
}

function nodeAt(tree, path) {
  let node = tree;
  for (const seg of path) {
    if (node === undefined) return undefined;
    node = node.children.get(segKey(seg));
  }
  return node;
}

function dottedName(ref) {
  if (ref.kind !== 'Ref' || ref.head.kind !== 'Var') return null;
  const parts = [ref.head.name];
  for (const seg of ref.path) {
    if (seg.kind !== 'Scalar' || typeof seg.value !== 'string') return null;
    parts.push(seg.value);
  }
  return parts.join('.');
}

function walkCalls(node, visit) {
  if (!node || typeof node !== 'object') return;
  if (node.kind === 'Call') visit(node);
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) for (const item of value) walkCalls(item, visit);
    else if (value !== null && typeof value === 'object' && value.kind !== undefined) walkCalls(value, visit);
  }
}

/** The `functions` stage: a call whose target no builtin or rule defines is a type error. */
export function checkFunctions(program) {
  const errors = [];
  const locals = new Set();
  const collectLocals = (node) => {
    if (!node || typeof node !== 'object') return;
    if (node.kind === 'Call' && node.target?.name === 'assign') {
      walkCalls(node.args[0], () => {});
      const vars = [];
      const grab = (t) => {
        if (t?.kind === 'Var') vars.push(t.name);
        else if (t?.kind === 'ArrayTerm' || t?.kind === 'SetTerm') t.items.forEach(grab);
        else if (t?.kind === 'ObjectTerm') t.entries.forEach(([, val]) => grab(val));
      };
      grab(node.args[0]);
      for (const name of vars) locals.add(name);
    }
    if (node.kind === 'Some') for (const v of node.vars) locals.add(v.name);
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) for (const item of value) collectLocals(item);
      else if (value !== null && typeof value === 'object' && value.kind !== undefined) collectLocals(value);
    }
  };
  for (const mod of orderedModules(program)) {
    for (const rule of mod.rules) {
      for (const arg of rule.args ?? []) if (arg.kind === 'Var') locals.add(arg.name);
      collectLocals(rule);
    }
  }
  collectLocals(program.query);
  const visit = (node) => {
    if (node.target !== null) return;
    if (node.fn.kind === 'Ref' && node.fn.head.kind === 'Var' && locals.has(node.fn.head.name)) return;
    const name = dottedName(node.fn);
    if (name !== null) errors.push({ code: CODES.type, message: `undefined function ${name}` });
  };
  for (const mod of orderedModules(program)) for (const rule of mod.rules) walkCalls(rule, visit);
  walkCalls(program.query, visit);
  if (errors.length > 0) throw new RegoError(errors);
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
        return { type: this.ruleTypes.get(pathKey(node.path)) ?? ANY, rest: path.slice(i) };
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

  // A parameter's type from the declared arguments the body passes it straight to.
  paramConstraints(rule, arity) {
    const names = (rule.args ?? []).map((arg) => (arg.kind === 'Var' ? arg.name : null));
    const found = new Array(arity).fill(null);
    walkCalls(rule, (node) => {
      if (node.target?.kind !== 'builtin') return;
      const entry = catalogueEntry(node.target.name);
      node.args.slice(0, entry.arity).forEach((arg, i) => {
        if (arg.kind !== 'Var') return;
        const p = names.indexOf(arg.name);
        if (p >= 0 && found[p] === null && !isAny(entry.decl.args[i])) found[p] = entry.decl.args[i];
      });
    });
    return found.map((t) => t ?? ANY);
  }

  computeRuleSet(rs) {
    const key = pathKey(rs.path);
    const defs = [...rs.rules, ...(rs.default ? [rs.default] : [])];
    if (rs.kind === 'function') {
      const arity = defs[0]?.args?.length ?? 0;
      const params = defs.reduce(
        (acc, rule) => acc.map((t, i) => (isAny(t) ? this.paramConstraints(rule, arity)[i] : t)),
        new Array(arity).fill(ANY),
      );
      const result = unionOf(defs.map((rule) => this.definitionType(rule, params)));
      this.signatures.set(key, { params, result });
      this.ruleTypes.set(key, result);
    } else if (rs.kind === 'set') {
      this.ruleTypes.set(key, setOf(unionOf(defs.map((rule) => this.definitionType(rule)))));
    } else if (rs.kind === 'object') {
      const keys = unionOf(defs.map((rule) => {
        const env = this.ruleEnv(rule);
        inferBody(this.ctx, rule.body, env);
        return rule.key ? inferTerm(this.ctx, rule.key, env) : scalar('string');
      }));
      const values = unionOf(defs.map((rule) => this.definitionType(rule)));
      this.ruleTypes.set(key, dynamicObject(keys, values));
    } else {
      this.ruleTypes.set(key, unionOf(defs.map((rule) => this.definitionType(rule))));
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
