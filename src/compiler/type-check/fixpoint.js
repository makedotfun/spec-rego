// The type fixpoint (L035-type-check): the type of every rule set and function, inferred by iterating the
// program until nothing changes. A rule's type comes from its definitions' value (complete/function), element
// (set) or key/value (object) terms, read in the env its body (and, for functions, its head value) refines:
// a var used as `x + 1` is a number, a var passed to `count` is a string, array, object or set.

import { refPathText } from '../../core/text.js';
import { compareStrings } from '../../core/value.js';
import { ruleSetsInOrder } from '../modules/safety.js';
import { BOOL_T, ANY, sameType, unionOf } from './unify.js';
import { checkCall } from './calls.js';
import { inferTerm, makeCtx } from './engine.js';
import { bindPattern, patternType } from './patterns.js';
import { checkBody } from './body.js';

/** The program's modules in file-name order, the order OPA reads them in. */
export function orderedModules(program) {
  return program.modules
    .map((mod, idx) => ({ mod, name: `module-${idx}.rego` }))
    .sort((a, b) => compareStrings(a.name, b.name))
    .map((entry) => entry.mod);
}

/** A checking context whose errors are discarded; only the env it refines is kept. */
function silentCtx(program, ruleTypes, funcTypes) {
  const ctx = makeCtx(program, ruleTypes, funcTypes);
  ctx.checkBody = checkBody;
  ctx.checkCall = checkCall;
  return ctx;
}

/** The env for a rule definition: its args bound to `any`, then its body (then its head) checked in it. */
function definitionEnv(rule, ctx) {
  const env = new Map();
  if (rule.args) for (const a of rule.args) bindPattern(a, ANY, env);
  checkBody(rule.body, env, ctx);
  for (const s of rule.ref.path) inferTerm(s, env, ctx);
  if (rule.key) inferTerm(rule.key, env, ctx);
  if (rule.value) inferTerm(rule.value, env, ctx);
  return env;
}

/** The value type of one complete or function definition, and its refined arg types. */
function completeType(rule, ctx) {
  const env = definitionEnv(rule, ctx);
  const value = rule.value === null || rule.value === undefined ? BOOL_T : inferTerm(rule.value, env, ctx);
  const args = rule.args ? rule.args.map((a) => patternType(a, env)) : null;
  return { value, args };
}

/** The type of a set rule set: `set[union of element types]`. */
function setType(defs, ctx) {
  const elems = [];
  for (const def of defs) {
    const env = definitionEnv(def, ctx);
    elems.push(inferTerm(def.key, env, ctx));
  }
  return { rule: { kind: 'set', of: unionOf(elems) }, func: null };
}

/** The type of an object rule set: static fields from ground string keys, a dynamic part otherwise. */
function objectType(defs, ctx) {
  const stat = new Map();
  let dynKey = null;
  let dynValue = null;
  for (const def of defs) {
    const env = definitionEnv(def, ctx);
    const kt = inferTerm(def.key, env, ctx);
    const vt = def.value === null || def.value === undefined ? BOOL_T : inferTerm(def.value, env, ctx);
    if (def.key.kind === 'Scalar' && typeof def.key.value === 'string') {
      const key = def.key.value;
      stat.set(key, stat.has(key) ? unionOf([stat.get(key), vt]) : vt);
    } else {
      dynKey = dynKey === null ? kt : unionOf([dynKey, kt]);
      dynValue = dynValue === null ? vt : unionOf([dynValue, vt]);
    }
  }
  const fields = [...stat.entries()].map(([key, value]) => ({ key, value }));
  const dyn = dynKey === null ? null : { key: dynKey, value: dynValue };
  return { rule: { kind: 'object', static: fields.length === 0 && dyn !== null ? null : fields, dynamic: dyn }, func: null };
}

/** The type of a function rule set: argument types from patterns, result the union of values. */
function functionType(defs, ctx) {
  const values = [];
  const argLists = [];
  for (const def of defs) {
    const t = completeType(def, ctx);
    values.push(t.value);
    argLists.push(t.args);
  }
  const arity = argLists[0] === null ? 0 : argLists[0].length;
  const args = [];
  for (let i = 0; i < arity; i++) args.push(unionOf(argLists.map((list) => list[i])));
  return { rule: unionOf(values), func: { args, result: unionOf(values) } };
}

/** The type of one rule set, from all its definitions and their else chains (defaults included). */
function ruleSetType(ruleset, ctx) {
  const defs = [];
  for (const rule of [...ruleset.rules, ...ruleset.defaults]) {
    let cur = rule;
    while (cur !== null && cur !== undefined) {
      defs.push(cur);
      cur = cur.else;
    }
  }
  if (ruleset.kind === 'ref') {
    // A ref-head rule (L018, unlanded): the document it builds is a nested structure the ref-head leaf
    // defines, so its type is not derivable here; `any` keeps queries over it unchecked rather than
    // reporting a ref that does exist.
    return { rule: ANY, func: null };
  }
  if (ruleset.kind === 'function') return functionType(defs, ctx);
  if (ruleset.kind === 'set') return setType(defs, ctx);
  if (ruleset.kind === 'object') return objectType(defs, ctx);
  const values = [];
  for (const def of defs) values.push(completeType(def, ctx).value);
  return { rule: unionOf(values), func: null };
}

/** The type of every rule set and function, by iterating until nothing changes. */
export function computeTypes(program) {
  const ordered = orderedModules(program);
  const sets = ruleSetsInOrder(ordered, program.tree);
  const ruleTypes = new Map();
  const funcTypes = new Map();
  for (const rs of sets) {
    const key = refPathText(rs.path);
    if (rs.node.rules.kind === 'function') {
      const first = rs.node.rules.rules[0] ?? rs.node.rules.defaults[0];
      const arity = first.args.length;
      funcTypes.set(key, { args: Array(arity).fill(ANY), result: ANY });
    } else ruleTypes.set(key, ANY);
  }
  for (let round = 0; round < 12; round++) {
    let changed = false;
    for (const rs of sets) {
      const key = refPathText(rs.path);
      const ctx = silentCtx(program, ruleTypes, funcTypes);
      const t = ruleSetType(rs.node.rules, ctx);
      if (rs.node.rules.kind === 'function') {
        const old = funcTypes.get(key);
        if (!sameType(old.result, t.func.result) || old.args.some((a, i) => !sameType(a, t.func.args[i]))) {
          funcTypes.set(key, t.func);
          changed = true;
        }
      } else {
        const old = ruleTypes.get(key);
        if (!sameType(old, t.rule)) {
          ruleTypes.set(key, t.rule);
          changed = true;
        }
      }
    }
    if (!changed) break;
  }
  return { ruleTypes, funcTypes };
}

/** The rule sets of `program` in OPA's order, each `{path, rules}` with `path` the dotted name. */
export function ruleSets(program) {
  const ordered = orderedModules(program);
  return ruleSetsInOrder(ordered, program.tree).map((rs) => ({ path: rs.path, rules: rs.node.rules }));
}
