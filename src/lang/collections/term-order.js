// L014-collections: OPA's order over terms, `ast.Compare`, which fixes the order a set's elements and an object's
// entries are evaluated in (DESIGN.md "Set and object terms evaluate in term order"). Scalar values sort first, in
// value order (null < boolean < number < string); then templates, variables by name, refs by head and path, arrays
// element by element, objects by sorted key and then value, sets by sorted element, and the comprehensions and calls
// last. Two terms that compare equal keep their source order, so of equal elements the one written first stands.

import { compare, compareStrings, typeName } from '../../core/value.js';

const RANKS = new Map([
  ['Template', 4],
  ['Var', 5],
  ['Ref', 6],
  ['ArrayTerm', 7],
  ['ObjectTerm', 8],
  ['SetTerm', 9],
  ['ArrayCompr', 10],
  ['ObjectCompr', 11],
  ['SetCompr', 12],
  ['Call', 13],
]);

const SCALAR_RANKS = new Map([['null', 0], ['boolean', 1], ['number', 2], ['string', 3]]);

function rankOf(term) {
  if (term.kind === 'Scalar') return SCALAR_RANKS.get(typeName(term.value));
  const rank = RANKS.get(term.kind);
  return rank === undefined ? 14 : rank;
}

function textOf(term) {
  return typeof term.text === 'string' ? term.text : '';
}

function compareLists(a, b) {
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i += 1) {
    const c = compareTerms(a[i], b[i]);
    if (c !== 0) return c;
  }
  return Math.sign(a.length - b.length);
}

function compareObjects(a, b) {
  const left = a.entries.slice().sort((x, y) => compareTerms(x[0], y[0]));
  const right = b.entries.slice().sort((x, y) => compareTerms(x[0], y[0]));
  const len = Math.min(left.length, right.length);
  for (let i = 0; i < len; i += 1) {
    const c = compareTerms(left[i][0], right[i][0]) || compareTerms(left[i][1], right[i][1]);
    if (c !== 0) return c;
  }
  return Math.sign(left.length - right.length);
}

function compareTemplateParts(a, b) {
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i += 1) {
    const x = a[i];
    const y = b[i];
    const xIsText = typeof x === 'string';
    const yIsText = typeof y === 'string';
    if (xIsText !== yIsText) return xIsText ? -1 : 1;
    const c = xIsText ? compareStrings(x, y) : compareTerms(x, y);
    if (c !== 0) return c;
  }
  return Math.sign(a.length - b.length);
}

/** Compare two terms as OPA compares values: <0, 0, >0. */
export function compareTerms(a, b) {
  const ra = rankOf(a);
  const rb = rankOf(b);
  if (ra !== rb) return ra < rb ? -1 : 1;
  if (a.kind === 'Scalar') return compare(a.value, b.value);
  switch (a.kind) {
    case 'Var':
      return compareStrings(a.name, b.name);
    case 'Ref':
      return compareLists([a.head, ...a.path], [b.head, ...b.path]);
    case 'ArrayTerm':
      return compareLists(a.items, b.items);
    case 'SetTerm':
      return compareLists(sortTerms(a.items), sortTerms(b.items));
    case 'ObjectTerm':
      return compareObjects(a, b);
    case 'Call':
      return compareLists([a.fn, ...a.args], [b.fn, ...b.args]);
    case 'ArrayCompr':
    case 'SetCompr':
      return compareTerms(a.term, b.term) || compareStrings(textOf(a), textOf(b));
    case 'ObjectCompr':
      return compareTerms(a.key, b.key) || compareTerms(a.value, b.value) || compareStrings(textOf(a), textOf(b));
    case 'Template':
      return compareTemplateParts(a.parts, b.parts);
    default:
      return compareStrings(textOf(a), textOf(b));
  }
}

/** The terms in `compareTerms` order; the sort is stable, so equal terms keep their source order. */
export function sortTerms(terms) {
  return terms.slice().sort(compareTerms);
}
