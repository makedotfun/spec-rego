// L035-type-check: the `functions` and `types` compile stages (DESIGN.md "Compile stages").
// checkFunctions reports a call of an undefined function. checkTypes infers every rule's and
// function's type, then checks each call against its declaration or inferred signature and each
// ref against the type it indexes, reporting rego_type_error as OPA v1.23.0 does. Input and base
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
    if (node.kind === 'SomeIn' || node.kind === 'Every') {
      for (const t of [node.key, node.value]) if (t?.kind === 'Var') locals.add(t.name);
    }
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) for (const item of value) collectLocals(item);
      else if (value !== null && typeof value === 'object' && value.kind !== undefined) collectLocals(value);
    }
  };
  for (const mod of orderedModules(program)) {
    for (const rule of mod.rules) {
      const grabArg = (t) => {
        if (t?.kind === 'Var') locals.add(t.name);
        else if (t?.kind === 'ArrayTerm' || t?.kind === 'SetTerm') t.items.forEach(grabArg);
        else if (t?.kind === 'ObjectTerm') t.entries.forEach(([, val]) => grabArg(val));
      };
      for (const arg of rule.args ?? []) grabArg(arg);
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

  // A parameter's type from the declared arguments the bodies pass it straight to, unioned over
  // every definition: one definition may require a string of it and another a number. A use in a
  // body outside such an argument (a guard like is_number(t) or t > 0) widens it to any, as OPA
  // does: the guard, not the call, decides.
  paramConstraints(defs, arity) {
    const found = Array.from({ length: arity }, () => []);
    const widened = new Array(arity).fill(false);
    const countVars = (node, name) => {
      if (!node || typeof node !== 'object') return 0;
      let n = node.kind === 'Var' && node.name === name ? 1 : 0;
      for (const value of Object.values(node)) {
        if (Array.isArray(value)) for (const item of value) n += countVars(item, name);
        else if (value !== null && typeof value === 'object' && value.kind !== undefined) {
          n += countVars(value, name);
        }
      }
      return n;
    };
    for (const rule of defs) {
      const names = (rule.args ?? []).map((arg) => (arg.kind === 'Var' ? arg.name : null));
      const typed = new Array(arity).fill(0);
      const visit = (node, inBody) => {
        if (node.target?.kind !== 'builtin' && node.target?.kind !== 'function') return;
        const entry = node.target.kind === 'builtin' ? catalogueEntry(node.target.name) : undefined;
        const sig = node.target.kind === 'function'
          ? this.signatures.get(pathKey(node.target.path)) : undefined;
        const want = entry !== undefined ? entry.decl.args : sig?.params ?? [];
        const result = entry !== undefined ? entry.decl.result : sig?.result;
        node.args.forEach((arg, i) => {
          if (arg.kind !== 'Var') return;
          const p = names.indexOf(arg.name);
          if (p < 0) return;
          const decl = i < want.length ? want[i] : i === want.length ? result : undefined;
          if (decl !== undefined && !isAny(decl)) {
            found[p].push(decl);
            if (inBody) typed[p] += 1;
          }
        });
      };
      const scan = (r) => {
        walkCalls(r.value, (node) => visit(node, false));
        walkCalls(r.key, (node) => visit(node, false));
        walkCalls(r.body, (node) => visit(node, true));
        names.forEach((name, p) => {
          if (name !== null && countVars(r.body, name) > typed[p]) widened[p] = true;
        });
        if (r.else) scan(r.else);
      };
      scan(rule);
    }
    return found.map((ts, p) => (!widened[p] && ts.length > 0 ? unionOf(ts) : ANY));
  }

  computeRuleSet(rs) {
    const key = pathKey(rs.path);
    const defs = [...rs.rules, ...(rs.default ? [rs.default] : [])];
    if (rs.kind === 'function') {
      const arity = defs[0]?.args?.length ?? 0;
      const params = this.paramConstraints(defs, arity);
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
