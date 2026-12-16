// OPA's rule dependency graph: refs select rules through GetRulesDynamic, variable terms are narrowed by finite
// bindings ahead of them, and every edge is marked static or dynamic for the recursion messages.

import { equal, isArray, isNumber, isObject, isSet } from '../../core/value.js';
import { isInteger, toBigInt } from '../../core/number.js';
import { groundValue, isGroundTerm, refTerms } from './terms.js';
import { isEqualityExpr } from './model.js';
import { rulesDynamic } from './tree.js';
import { collectExprVars, collectHeadVars, walkRuleRefs } from './walk.js';

const refOfTerms = (terms) => ({ kind: 'Ref', head: terms[0], path: terms.slice(1) });

function memberValues(value) {
  if (isArray(value)) return value;
  if (isSet(value)) return value.values();
  if (isObject(value)) return value.entries().map(([, v]) => v);
  return null;
}

export { memberValues };

function arrayIndex(key, length) {
  if (!isNumber(key) || /[eE]/.test(key.text) || !isInteger(key)) return -1;
  const index = toBigInt(key);
  return index === null || index < 0n || index >= BigInt(length) ? -1 : Number(index);
}

function getMember(value, key) {
  if (isArray(value)) {
    const index = arrayIndex(key, value.length);
    return index < 0 ? undefined : value[index];
  }
  if (isSet(value)) return value.has(key) ? key : undefined;
  if (isObject(value)) return value.get(key);
  return undefined;
}

function indexedValues(values, term) {
  const got = groundValue(term);
  if (!got.ok) return null;
  const next = [];
  for (const value of values) {
    const member = getMember(value, got.value);
    if (member !== undefined) next.push(member);
  }
  return next;
}

function refValues(terms, known) {
  const first = termValues(terms[0], known);
  if (!first.ok) return first;
  let acc = first.values;
  for (let i = 1; i < terms.length; i += 1) {
    if (isGroundTerm(terms[i])) {
      const next = indexedValues(acc, terms[i]);
      if (next === null) return { ok: false };
      acc = next;
    } else {
      const next = [];
      for (const value of acc) {
        const members = memberValues(value);
        if (members === null) return { ok: false };
        next.push(...members);
      }
      acc = next;
    }
    if (acc.length > 64) return { ok: false };
  }
  return { ok: true, values: acc };
}

function termValues(term, known) {
  if (term.kind === 'Var') {
    if (known === undefined || !known.has(term.name)) return { ok: false };
    return { ok: true, values: known.get(term.name) };
  }
  if (term.kind === 'Ref') return refValues(refTerms(term), known);
  if (isGroundTerm(term)) {
    const got = groundValue(term);
    return got.ok ? { ok: true, values: [got.value] } : { ok: false };
  }
  return { ok: false };
}

function varBinding(expr, known) {
  const [lhs, rhs] = expr.term.args;
  if (lhs?.kind === 'Var') {
    const got = termValues(rhs, known);
    if (got.ok) return { variable: lhs, values: got.values };
  }
  if (rhs?.kind === 'Var') {
    const got = termValues(lhs, known);
    if (got.ok) return { variable: rhs, values: got.values };
  }
  return null;
}

export function orderedVarBindings(body) {
  const bindings = [];
  let known;
  body.forEach((expr, index) => {
    if (!isEqualityExpr(expr) || (expr.with ?? []).length > 0) return;
    const found = varBinding(expr, known);
    if (found === null) return;
    if (known === undefined) known = new Map();
    if (known.has(found.variable.name)) return;
    known.set(found.variable.name, found.values);
    bindings.push({ index, variable: found.variable.name, values: found.values });
  });
  return bindings;
}

function knownBefore(bindings, index) {
  const known = new Map();
  for (const binding of bindings) {
    if (binding.index >= index) break;
    known.set(binding.variable, binding.values);
  }
  return known;
}

function refVarCount(terms, name) {
  return terms.filter((term) => term.kind === 'Var' && term.name === name).length;
}

function termsValueEqual(a, b) {
  const ga = groundValue(a);
  const gb = groundValue(b);
  if (!ga.ok || !gb.ok) return false;
  return equal(ga.value, gb.value);
}

function ruleTermAt(target, i) {
  const pkg = target.pkgTerms;
  const head = target.headTerms;
  if (i < pkg.length) return pkg[i];
  const j = i - pkg.length;
  return j < head.length ? head[j] : undefined;
}

/**
 * Whether `ref` selects `target` whatever its bound variables hold (OPA refSelectsRule), appending positions of
 * variable terms that must equal a target constant when `positions` is an array.
 */
export function refSelectsRule(ref, target, bound, positions) {
  const terms = refTerms(ref);
  const total = target.pkgTerms.length + target.headTerms.length;
  let res = true;
  const limit = Math.min(terms.length, total);
  for (let i = 1; i < limit; i += 1) {
    const rt = ruleTermAt(target, i);
    if (rt === undefined || !isGroundTerm(rt)) continue;
    const term = terms[i];
    if (term.kind === 'Var' && !bound.has(term.name) && refVarCount(terms, term.name) === 1) continue;
    if (isGroundTerm(term)) {
      if (!termsValueEqual(term, rt)) return false;
      continue;
    }
    if (positions === null) return false;
    res = false;
    positions.push(i);
  }
  return res;
}

function expandRefVars(ref, known) {
  const terms = refTerms(ref);
  let expanded = [terms];
  for (let i = 1; i < terms.length; i += 1) {
    if (isGroundTerm(terms[i])) continue;
    const got = termValues(terms[i], known);
    if (!got.ok || got.values.length === 0) continue;
    if (expanded.length * got.values.length > 64) continue;
    const next = [];
    for (const prefix of expanded) {
      for (const value of got.values) {
        const cp = [...prefix];
        cp[i] = { kind: 'Scalar', value };
        next.push(cp);
      }
    }
    expanded = next;
  }
  return expanded.map((termsList) => refOfTerms(termsList));
}

function varsBefore(model, index) {
  const bound = new Set();
  collectHeadVars(model, bound);
  for (const expr of model.body.slice(0, Math.min(index, model.body.length))) collectExprVars(expr, bound);
  return bound;
}

function addEdge(edges, from, to) {
  let set = edges.get(from);
  if (set === undefined) {
    set = new Set();
    edges.set(from, set);
  }
  set.add(to);
}

function addTargetDependency(state, source, target) {
  for (let link = target; link !== null && link !== undefined; link = link.else) addEdge(state.edges, source, link);
}

function addDependency(state, source, dep) {
  dep.list.push(dep.entry);
  addTargetDependency(state, source, dep.entry.rule);
}

function depsForRef(state, source, ref, at, kindInfo) {
  const { bindings, bound } = kindInfo;
  const terms = refTerms(ref);
  const hasVar = terms.slice(1).some((term) => !isGroundTerm(term));
  if (!hasVar) {
    for (const target of rulesDynamic(state.tree, terms, state.byRaw)) {
      addDependency(state, source, {
        list: state.deps, entry: { src: ref, sel: ref, at, bound, rule: target, static: true },
      });
    }
    return false;
  }
  const known = knownBefore(bindings, at);
  if (known.size === 0) {
    for (const target of rulesDynamic(state.tree, terms, state.byRaw)) {
      const isStatic = refSelectsRule(ref, target, bound, null);
      addDependency(state, source, {
        list: state.deps, entry: { src: ref, sel: ref, at, bound, rule: target, static: isStatic },
      });
    }
    return false;
  }
  const expanded = expandRefVars(ref, known);
  const sel = expanded.length === 1 ? expanded[0] : ref;
  for (const concrete of expanded) {
    for (const target of rulesDynamic(state.tree, refTerms(concrete), state.byRaw)) {
      const isStatic = refSelectsRule(sel, target, bound, null);
      addDependency(state, source, {
        list: state.deps, entry: { src: ref, sel, at, bound, rule: target, static: isStatic },
      });
    }
  }
  return false;
}

function addDynamic(state, source, deps) {
  const staticRules = new Set(deps.filter((dep) => dep.static).map((dep) => dep.rule));
  const refs = [];
  for (const dep of deps) {
    if (staticRules.has(dep.rule)) continue;
    const last = refs[refs.length - 1];
    if (last === undefined || last.src !== dep.src) {
      refs.push({ src: dep.src, ref: dep.src, sel: dep.sel, at: dep.at, bound: dep.bound, rules: [dep.rule] });
    } else {
      last.rules.push(dep.rule);
    }
  }
  if (refs.length > 0) state.dynamic.set(source, refs);
}

function buildForRule(state, model) {
  const bindings = orderedVarBindings(model.body);
  state.deps = [];
  walkRuleRefs(model, (ref, at) => {
    const bound = varsBefore(model, at);
    return depsForRef(state, model, ref, at, { bindings, bound });
  });
  if (state.deps.some((dep) => !dep.static)) addDynamic(state, model, state.deps);
  state.deps = [];
}

/** Builds the dependency graph of `models`: {models, edges, dynamic}. */
export function buildGraph(models, tree) {
  const byRaw = new Map();
  for (const model of models) byRaw.set(model.raw, model);
  const state = { tree, byRaw, edges: new Map(), dynamic: new Map(), deps: [] };
  for (const model of models) buildForRule(state, model);
  return { models, edges: state.edges, dynamic: state.dynamic };
}
