// Term helpers for ./hoist.js: the variables a pattern binds, a term reads and a literal
// binds; whether a query chain's taken-out terms may be sequenced together; and the call
// targets of a `some … in` pattern, which the modules stage does not resolve (it reads a
// pattern's variables as locals and leaves its calls alone), so a pattern that is a call
// (`some numbers.range(1, 1) in [[1]]`) would otherwise evaluate to nothing.

import { treeNodeAt } from '../../compiler/modules.js';
import { catalogueEntry } from '../../core/catalogue.js';

export const CLOSURES = new Set(['ArrayCompr', 'SetCompr', 'ObjectCompr']);
export const isCallOf = (term, name) => term?.kind === 'Call' && term.target?.kind === 'builtin'
  && term.target.name === name && term.args.length === 2;

// The names a pattern binds: a variable, or what an array or object pattern holds.
export function patternVars(term, out = new Set()) {
  if (term?.kind === 'Var') out.add(term.name);
  else if (term?.kind === 'ArrayTerm') term.items.forEach((item) => patternVars(item, out));
  else if (term?.kind === 'ObjectTerm') term.entries.forEach(([, value]) => patternVars(value, out));
  return out;
}

// The variables `term` reads where evaluating it reads them: not inside a comprehension,
// and not in a call's output argument. `inputsOf` gives a call's input arguments.
export function readVars(term, inputsOf, out = new Set()) {
  if (term === null || typeof term !== 'object' || CLOSURES.has(term.kind)) return out;
  if (term.kind === 'Var') out.add(term.name);
  else if (term.kind === 'Ref') {
    readVars(term.head, inputsOf, out);
    term.path.forEach((seg) => readVars(seg, inputsOf, out));
  } else if (term.kind === 'Call') inputsOf(term).forEach((arg) => readVars(arg, inputsOf, out));
  else if (term.kind === 'ArrayTerm' || term.kind === 'SetTerm') {
    term.items.forEach((item) => readVars(item, inputsOf, out));
  } else if (term.kind === 'ObjectTerm') {
    term.entries.forEach(([key, value]) => { readVars(key, inputsOf, out); readVars(value, inputsOf, out); });
  } else if (term.kind === 'Template') {
    term.parts.forEach((part) => { if (typeof part !== 'string') readVars(part, inputsOf, out); });
  }
  return out;
}

// The variables a literal binds, roughly: its patterns, and the variables of its refs.
export function boundVars(lit, inputsOf, out = new Set()) {
  const scan = (term) => {
    if (term === null || typeof term !== 'object' || CLOSURES.has(term.kind)) return;
    if (term.kind === 'Ref') term.path.forEach((seg) => readVars(seg, inputsOf, out));
    for (const field of ['args', 'items', 'entries', 'parts', 'path']) {
      if (Array.isArray(term[field])) term[field].flat(2).forEach(scan);
    }
    if (term.head && typeof term.head === 'object') scan(term.head);
  };
  if (lit.kind === 'Expr') {
    scan(lit.term);
    if (isCallOf(lit.term, 'assign') || isCallOf(lit.term, 'eq')) {
      lit.term.args.forEach((arg) => patternVars(arg, out));
    }
  } else if (lit.kind === 'SomeIn') {
    scan(lit.domain);
    patternVars(lit.key, out);
    patternVars(lit.value, out);
  } else if (lit.kind === 'Every') scan(lit.domain);
  return out;
}

/**
 * The query body safety refused as a chain, its taken-out terms sequenced into its first
 * literal that has any, so each binds its variable before any literal checks it: only
 * when every taken-out term reads nothing but `some` variables, root documents and
 * variables bound before that literal, else each literal keeps its own. `records` holds
 * {lit, hoists} for the body's literals, `sequenced(term, hoists)` the sequencing.
 */
export function poolRecords(records, literals, inputsOf, sequenced) {
  const held = records.filter(({ hoists }) => hoists.length > 0);
  if (held.length === 0) return;
  const first = held[0].lit;
  const allowed = new Set(['data', 'input']);
  for (const lit of literals) {
    if (lit === first) break;
    boundVars(lit, inputsOf, allowed);
  }
  for (const lit of literals) if (lit.kind === 'Some') for (const v of lit.vars) allowed.add(v.name);
  const hoists = held.flatMap((record) => record.hoists);
  const withKey = JSON.stringify(first.with ?? []);
  const poolable = held.every(({ lit }) => JSON.stringify(lit.with ?? []) === withKey)
    && hoists.every((hoist) => [...readVars(hoist.term.args[1], inputsOf)]
    .every((name) => allowed.has(name) || name.startsWith('_$some')));
  for (const { lit, hoists: own } of held) {
    const taken = poolable && lit === first ? hoists : poolable ? [] : own;
    if (lit.kind === 'Expr') lit.term = sequenced(lit.term, taken);
    else lit.domain = sequenced(lit.domain, taken);
  }
}

// The target of the call `call` as the modules stage resolves one: a builtin of the
// catalogue by its dotted name, or a function of the rule tree by its `data` path.
function callTarget(call, tree) {
  const { fn } = call;
  if (fn.kind !== 'Ref' || fn.head.kind !== 'Var') return null;
  if (!fn.path.every((seg) => seg.kind === 'Scalar' && typeof seg.value === 'string')) return null;
  const parts = [fn.head.name, ...fn.path.map((seg) => seg.value)];
  if (parts[0] === 'data' && tree) {
    const node = treeNodeAt(tree, parts.slice(1));
    if (node?.rules?.kind === 'function') return { kind: 'function', path: parts.slice(1) };
  }
  const name = parts.join('.');
  return catalogueEntry(name) !== undefined ? { kind: 'builtin', name } : null;
}

/** Resolves the call targets under `node` that no stage resolved, in place. */
export function resolvePatternCalls(node, tree) {
  if (Array.isArray(node)) {
    node.forEach((item) => resolvePatternCalls(item, tree));
    return;
  }
  if (node === null || typeof node !== 'object') return;
  if (node.kind === 'Call' && !node.target) node.target = callTarget(node, tree);
  for (const [field, value] of Object.entries(node)) {
    if (field !== 'target' && value !== null && typeof value === 'object') resolvePatternCalls(value, tree);
  }
}
