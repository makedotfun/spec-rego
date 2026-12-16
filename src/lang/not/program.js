// L021-not: the safety verdict over a whole program and the reordering that follows it (not/safety.js
// analyses one body): rules in file-name order, then the query, each rule's head after its body.

import { compareStrings } from '../../core/value.js';
import { bodyAnalysis, displayName, literalRP, patternVarsOf, termRP } from './safety.js';

const union = (...sets) => new Set(sets.flatMap((s) => [...s]));
const minus = (a, b) => new Set([...a].filter((v) => !b.has(v)));

/** The modules of `modules` in file-name order, as the modules stage takes them. */
export function orderedModules(modules) {
  const names = modules.map((_, i) => `module-${i}.rego`).sort(compareStrings);
  return names.map((name) => modules[Number(name.slice(7, -5))]);
}

function headUnsafe(rule, bound, tree) {
  const terms = [...rule.ref.path, rule.key, rule.value].filter((t) => t !== null && t !== undefined);
  for (const term of terms) {
    if (term.kind === 'Var') {
      if (!bound.has(term.name)) return term.name;
      continue;
    }
    const sub = termRP(term, bound, tree);
    for (const v of minus(sub.req, sub.prod)) if (!bound.has(v)) return v;
  }
  return null;
}

/** The display name of the first unsafe variable of `program`, in OPA's order, or null when it is safe. */
export function firstUnsafe(program) {
  const tree = program.tree;
  const show = (name) => displayName(program.localNames?.get(name) ?? name);
  for (const mod of orderedModules(program.modules)) {
    for (const rule of mod.rules) {
      for (let link = rule; link !== null && link !== undefined; link = link.else) {
        const initial = (link.args ?? []).flatMap((a) => patternVarsOf(a));
        const bodyRes = bodyAnalysis(link.body, new Set(initial), tree);
        if (bodyRes.requiredOutside.length > 0) return show(bodyRes.requiredOutside[0]);
        const head = headUnsafe(link, bodyRes.bound, tree);
        if (head !== null) return show(head);
      }
    }
  }
  const queryRes = bodyAnalysis(program.query, new Set(), tree);
  return queryRes.requiredOutside.length > 0 ? show(queryRes.requiredOutside[0]) : null;
}

// Every comprehension body under `node`, reordered under `bound`.
function reorderComprehensions(node, bound, tree) {
  if (node === null || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    node.forEach((item) => reorderComprehensions(item, bound, tree));
    return;
  }
  if (node.kind === 'ArrayCompr' || node.kind === 'SetCompr' || node.kind === 'ObjectCompr') {
    node.body = reorderBody(node.body, bound, tree);
    return;
  }
  for (const [field, value] of Object.entries(node)) {
    if (field !== 'target') reorderComprehensions(value, bound, tree);
  }
}

function reorderNested(lit, bound, tree) {
  if (lit.kind === 'Not') lit.body = reorderBody(lit.body, bound, tree);
  else if (lit.kind === 'Every') {
    const sub = termRP(lit.domain, bound, tree);
    const pv = union(new Set(patternVarsOf(lit.key)), new Set(patternVarsOf(lit.value)));
    lit.body = reorderBody(lit.body, union(bound, sub.prod, pv), tree);
  } else if (lit.kind === 'And' || lit.kind === 'Or') {
    lit.left = reorderBody(lit.left, bound, tree);
    lit.right = reorderBody(lit.right, bound, tree);
  }
  reorderComprehensions(lit, bound, tree);
}

function reorderBody(body, initial, tree) {
  const { order } = bodyAnalysis(body, initial, tree);
  const bound = new Set(initial);
  for (const lit of order) {
    reorderNested(lit, bound, tree);
    literalRP(lit, bound, tree).prod.forEach((v) => bound.add(v));
  }
  return order;
}

/** Every body of `program` in the order its literals become ready, as OPA's safety stage leaves it. */
export function reorderProgram(program) {
  const tree = program.tree;
  for (const mod of program.modules) {
    for (const rule of mod.rules) {
      for (let link = rule; link !== null && link !== undefined; link = link.else) {
        const initial = (link.args ?? []).flatMap((a) => patternVarsOf(a));
        link.body = reorderBody(link.body, new Set(initial), tree);
      }
    }
  }
  program.query = reorderBody(program.query, new Set(), tree);
}

/** The names a body binds for itself, for an operand scope's shadowing. */
export function boundNamesOf(body, tree) {
  return bodyAnalysis(body, new Set(), tree).bound;
}

