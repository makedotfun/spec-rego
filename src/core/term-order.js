// Term order (DESIGN.md "Where OPA decides"): set and object terms evaluate their elements in this order, so of
// equal elements the one that sorts first stands. By kind first — scalars, variables, refs, calls, then composite
// terms — then by the kind's parts. Terms that compare equal keep their source order: the sort this feeds is
// stable, and two equal scalars, say `1` and `1.0`, are one value spelled two ways.

import { compare, compareStrings } from './value.js';

const KIND_RANK = Object.freeze({
  Scalar: 0, Var: 1, Ref: 2, Call: 3, ArrayTerm: 4, SetTerm: 5, ObjectTerm: 6,
  ArrayCompr: 7, SetCompr: 8, ObjectCompr: 9, Template: 10,
});

/** Compares `xs` with `ys` element by element with `cmp`, then the shorter list first. */
function compareLists(xs, ys, cmp) {
  const len = Math.min(xs.length, ys.length);
  for (let i = 0; i < len; i++) {
    const c = cmp(xs[i], ys[i]);
    if (c !== 0) return c;
  }
  return Math.sign(xs.length - ys.length);
}

const compareTermLists = (xs, ys) => compareLists(xs, ys, compareTerms);
const compareObjectEntries = (xs, ys) => compareLists(xs, ys, (x, y) => compareTerms(x[0], y[0]) || compareTerms(x[1], y[1]));

/** -1, 0 or 1 as the term `a` sorts before, with or after the term `b`. */
export function compareTerms(a, b) {
  if (a === b) return 0;
  const ra = KIND_RANK[a.kind] ?? 99;
  const rb = KIND_RANK[b.kind] ?? 99;
  if (ra !== rb) return ra < rb ? -1 : 1;
  switch (a.kind) {
    case 'Scalar':
      return compare(a.value, b.value);
    case 'Var':
      return compareStrings(a.name, b.name);
    case 'Ref':
      return compareTerms(a.head, b.head) || compareTermLists(a.path, b.path);
    case 'Call':
      return compareTerms(a.fn, b.fn) || compareTermLists(a.args, b.args);
    case 'ArrayTerm':
    case 'SetTerm':
      return compareTermLists(a.items, b.items);
    case 'ObjectTerm':
      return compareObjectEntries(a.entries, b.entries);
    default:
      return compareStrings(a.text ?? '', b.text ?? '');
  }
}
