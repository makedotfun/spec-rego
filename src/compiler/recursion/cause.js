// OPA's dynamic recursion cause: the ref closing a cycle, the target values its variables must hold, and where
// those variables got their values (varOrigins, originNote, uncheckedCondition, dynamicCause).

import { catalogueEntry } from '../../core/catalogue.js';
import { textOf } from '../../core/text.js';
import { equal, typeName } from '../../core/value.js';
import { isEqualityExpr } from './model.js';
import { memberValues, refSelectsRule } from './graph.js';
import {
  constantPrefix, groundValue, hasRoot, isGroundTerm, refString, refTerms, termEquals, termString,
} from './terms.js';

const refOfTerms = (terms) => ({ kind: 'Ref', head: terms[0], path: terms.slice(1) });

function collectionValue(term, bindings, depth) {
  let cur = term;
  for (let i = depth; i <= bindings.size; i += 1) {
    if (cur?.kind !== 'Var') break;
    cur = bindings.get(cur.name);
    if (cur === undefined) return null;
  }
  if (cur === null || cur === undefined) return null;
  if (cur.kind !== 'ArrayTerm' && cur.kind !== 'SetTerm' && cur.kind !== 'ObjectTerm') return null;
  const got = groundValue(cur);
  return got.ok ? got.value : null;
}

function builtinOfCall(call) {
  if (call?.kind !== 'Call') return null;
  if (call.target?.kind !== 'builtin') return null;
  const entry = catalogueEntry(call.target.name);
  return entry === undefined ? null : { name: call.target.name, arity: entry.arity };
}

function outputOfCall(call, outputs) {
  const info = builtinOfCall(call);
  if (info === null || call.args.length !== info.arity + 1) return;
  const last = call.args[info.arity];
  if (last?.kind === 'Var') outputs.set(last.name, info.name);
}

function recordEqualityBinding(expr, bindings, outputs) {
  const [lhs, rhs] = expr.term.args;
  if (lhs?.kind === 'Var' && !bindings.has(lhs.name)) bindings.set(lhs.name, rhs);
  if (rhs?.kind === 'Var' && !bindings.has(rhs.name)) bindings.set(rhs.name, lhs);
  if (lhs?.kind === 'Var' && rhs?.kind === 'Call') {
    const info = builtinOfCall(rhs);
    if (info !== null && rhs.args.length === info.arity) outputs.set(lhs.name, info.name);
  }
}

function recordBindings(model, index) {
  const bindings = new Map();
  const outputs = new Map();
  const upto = Math.min(index, model.body.length);
  for (let i = 0; i < upto; i += 1) {
    const expr = model.body[i];
    if (expr.negated || (expr.with ?? []).length > 0) continue;
    if (isEqualityExpr(expr)) {
      recordEqualityBinding(expr, bindings, outputs);
      continue;
    }
    if (expr.term?.kind === 'Call') outputOfCall(expr.term, outputs);
  }
  return { bindings, outputs };
}

function headOrigins(model) {
  const head = new Map();
  for (const term of model.headTerms.slice(1)) {
    if (term.kind === 'Var') head.set(term.name, 'headKey');
  }
  if (model.key?.kind === 'Var') head.set(model.key.name, 'headKey');
  for (const arg of model.args ?? []) {
    if (arg?.kind === 'Var') head.set(arg.name, 'headArg');
  }
  return head;
}

function resolveOrigin(v, depth, model, state) {
  if (depth > model.body.length) return null;
  if (state.outputs.has(v)) return { kind: 'builtin', builtin: state.outputs.get(v) };
  const bound = state.bindings.get(v);
  if (bound !== undefined) {
    if (bound.kind === 'Var') return resolveOrigin(bound.name, depth + 1, model, state);
    if (bound.kind === 'Ref') {
      const terms = refTerms(bound);
      if (hasRoot(bound, 'input')) return { kind: 'input', ref: refOfTerms(constantPrefix(terms)) };
      if (hasRoot(bound, 'data')) return { kind: 'rule', ref: refOfTerms(constantPrefix(terms)) };
      if (terms.length === 2 && !isGroundTerm(terms[1])) {
        const collection = collectionValue(terms[0], state.bindings, depth);
        if (collection !== null) return { kind: 'collection', collection };
      }
    }
  }
  const kind = state.head.get(v);
  return kind === undefined ? null : { kind };
}

/** The origins of the variables in `selRef`'s path at body index `index`, as OPA's varOrigins computes them. */
export function varOrigins(model, index, selRef) {
  const { bindings, outputs } = recordBindings(model, index);
  const state = { bindings, outputs, head: headOrigins(model) };
  const origins = new Map();
  for (const term of refTerms(selRef).slice(1)) {
    if (term.kind !== 'Var') continue;
    const origin = resolveOrigin(term.name, 0, model, state);
    if (origin !== null) origins.set(term.name, origin);
  }
  return origins;
}

function dynamicCauseOf(graph, u, v) {
  const refs = graph.dynamic.get(u);
  if (refs === undefined) return null;
  const causes = new Map();
  for (let i = refs.length - 1; i >= 0; i -= 1) {
    const edge = refs[i];
    for (const b of edge.rules) {
      for (let link = b; link !== null && link !== undefined; link = link.else) causes.set(link, edge);
    }
  }
  return causes.get(v) ?? null;
}

export { dynamicCauseOf };

function builtinMayReturn(name, value) {
  const entry = catalogueEntry(name);
  if (entry === undefined || entry.decl?.result === undefined) return true;
  const kind = typeName(value);
  if (!['null', 'boolean', 'number', 'string'].includes(kind)) return true;
  const contains = (t) => {
    if (t.kind === 'any') return t.of.length === 0 || t.of.some(contains);
    return t.kind === kind;
  };
  return contains(entry.decl.result);
}

function uncheckedCondition(edge, source, conds, origins) {
  const terms = refTerms(edge.ref);
  for (const cond of conds) {
    const term = terms[cond.pos];
    if (term?.kind !== 'Var') continue;
    const origin = origins.get(term.name);
    if (origin === undefined) continue;
    const got = groundValue(cond.value);
    if (!got.ok) continue;
    if (origin.kind === 'collection') {
      const members = memberValues(origin.collection) ?? [];
      if (!members.some((m) => equal(m, got.value))) return cond;
    } else if (origin.kind === 'builtin' && !builtinMayReturn(origin.builtin, got.value)) {
      return cond;
    }
  }
  return null;
}

function causeConditions(refTermsList, targetTerms, positions) {
  const conds = [];
  for (const pos of positions) {
    const term = refTermsList[pos];
    const value = targetTerms[pos];
    const existing = conds.find((c) => termEquals(c.term, term));
    if (existing === undefined) {
      conds.push({ pos, term, value });
    } else if (!termEquals(existing.value, value)) {
      return { ok: false, conds: [] };
    }
  }
  return { ok: true, conds };
}

function originNote(edge, source, cond, origins) {
  const term = refTerms(edge.ref)[cond.pos];
  if (term?.kind === 'Ref') {
    return hasRoot(term, 'data') ? "rule values aren't known at compile time" : '';
  }
  if (term?.kind !== 'Var') return '';
  const origin = origins.get(term.name);
  if (origin === undefined) return '';
  const shown = termString(cond.term);
  if (origin.kind === 'input') return `${shown} comes from ${refString(origin.ref)}`;
  if (origin.kind === 'rule') {
    return `${shown} comes from rule ${refString(origin.ref)}, whose value isn't known at compile time`;
  }
  if (origin.kind === 'collection') {
    const members = memberValues(origin.collection) ?? [];
    if (members.length > 5) return `${shown} is one of ${members.length} values`;
    return `${shown} is one of ${textOf(origin.collection)}`;
  }
  if (origin.kind === 'builtin') return `${shown} is computed by ${origin.builtin}`;
  if (origin.kind === 'headKey') return `${shown} is a key of ${refString(source.ref)}`;
  if (origin.kind === 'headArg') return `${shown} is an argument of ${refString(source.ref)}`;
  return '';
}

function causeForEdge(graph, path, i, edge, source, target) {
  const edgeTerms = refTerms(edge.ref);
  const targetTerms = refTerms(target.ref);
  const kept = edgeTerms.slice(0, Math.min(edgeTerms.length, targetTerms.length));
  const ref = refOfTerms(kept);
  const origins = varOrigins(source, edge.at, edge.sel);
  const positions = [];
  refSelectsRule(edge.sel, target, edge.bound, positions);
  const { ok, conds } = causeConditions(kept, targetTerms, positions);
  const unchecked = uncheckedCondition(edge, source, conds, origins);
  let out = ` (${refString(ref)}`;
  if (i > 1) out += ` in ${refString(path[i - 1].ref)}`;
  if (!ok || unchecked !== null || conds.length === 0 || conds.length > 2) {
    return `${out} could refer to ${refString(target.ref)})`;
  }
  out += ` refers to ${refString(target.ref)}`;
  conds.forEach((cond, j) => {
    out += j === 0 ? ' if ' : ' and ';
    out += `${termString(cond.term)} is ${termString(cond.value)}`;
    const note = originNote(edge, source, cond, origins);
    if (note !== '') out += ` (${note})`;
  });
  return `${out})`;
}

/** OPA Graph.dynamicCause over the cycle `path`. */
export function dynamicCause(graph, path) {
  for (let i = 1; i < path.length; i += 1) {
    const edge = dynamicCauseOf(graph, path[i - 1], path[i]);
    if (edge !== null) return causeForEdge(graph, path, i, edge, path[i - 1], path[i]);
  }
  return '';
}

/** Whether every edge on `path` is static. */
export function pathIsStatic(graph, path) {
  for (let i = 1; i < path.length; i += 1) {
    if (dynamicCauseOf(graph, path[i - 1], path[i]) !== null) return false;
  }
  return true;
}
