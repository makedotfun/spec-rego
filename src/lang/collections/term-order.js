// The order of terms (DESIGN.md "Where OPA v1.23.0 decides"): set and object terms evaluate their elements in
// compare() order of the terms themselves, as OPA's ast.Compare orders values that are still terms. Scalars come
// first (null, boolean, number, string, by value), then variables by name, refs by head and path, arrays, objects
// and sets element by element, comprehensions, and calls last. Two terms this order calls equal (1 and 1.0, the
// same ref twice) are one element of a set term and one key of an object term, as OPA's parser builds them.

import { compare, compareStrings } from '../../core/value.js';

const RANK = {
  Var: 4, Ref: 5, ArrayTerm: 6, ObjectTerm: 7, SetTerm: 8,
  ArrayCompr: 9, ObjectCompr: 10, SetCompr: 11, Call: 12, Template: 13,
};

function rankOf(term) {
  if (term.kind !== 'Scalar') return RANK[term.kind] ?? 14;
  if (term.value === null) return 0;
  if (term.value === true || term.value === false) return 1;
  return typeof term.value === 'string' ? 3 : 2;
}

function compareSeq(a, b, cmp = compareTerms) {
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i += 1) {
    const c = cmp(a[i], b[i]);
    if (c !== 0) return c;
  }
  return Math.sign(a.length - b.length);
}

function compareMaybe(a, b) {
  if (a == null || b == null) return a == null && b == null ? 0 : a == null ? -1 : 1;
  return compareTerms(a, b);
}

function compareWith(a, b) {
  return compareSeq(a ?? [], b ?? [], (x, y) => compareTerms(x.target, y.target) || compareTerms(x.value, y.value));
}

function compareLiteral(a, b) {
  let c = compareStrings(a.kind, b.kind) || Math.sign((a.negated ? 1 : 0) - (b.negated ? 1 : 0));
  c = c || compareWith(a.with, b.with);
  for (const field of ['term', 'key', 'value', 'domain']) c = c || compareMaybe(a[field], b[field]);
  c = c || compareSeq(a.vars ?? [], b.vars ?? []);
  for (const field of ['body', 'left', 'right']) {
    c = c || compareSeq(a[field] ?? [], b[field] ?? [], compareLiteral);
  }
  return c;
}

const compareBody = (a, b) => compareSeq(a ?? [], b ?? [], compareLiteral);

function comparePart(a, b) {
  if (typeof a === 'string' || typeof b === 'string') {
    if (typeof a !== 'string' || typeof b !== 'string') return typeof a === 'string' ? -1 : 1;
    return compareStrings(a, b);
  }
  return compareTerms(a, b);
}

/** A set term's elements with term-equal duplicates dropped (the first stands), in term order. */
export function orderedSetItems(items) {
  const kept = [];
  for (const item of items) {
    if (!kept.some((other) => compareTerms(other, item) === 0)) kept.push(item);
  }
  return kept.sort(compareTerms);
}

/**
 * An object term's entries with term-equal keys collapsed (the first key stands, the last value), in term order
 * of their keys. The sort is stable, so entries whose keys compare alike keep their written order.
 */
export function orderedObjectEntries(entries) {
  const kept = [];
  for (const [key, value] of entries) {
    const at = kept.findIndex(([other]) => compareTerms(other, key) === 0);
    if (at === -1) kept.push([key, value]);
    else kept[at] = [kept[at][0], value];
  }
  return kept.sort((a, b) => compareTerms(a[0], b[0]));
}

function compareObjectTerms(a, b) {
  return compareSeq(orderedObjectEntries(a.entries), orderedObjectEntries(b.entries),
    (x, y) => compareTerms(x[0], y[0]) || compareTerms(x[1], y[1]));
}

function compareCompr(a, b) {
  let c = compareMaybe(a.term, b.term) || compareMaybe(a.key, b.key) || compareMaybe(a.value, b.value);
  return c || compareBody(a.body, b.body);
}

/** OPA's order of two terms: -1, 0 or 1. Equal here is one set element and one object key. */
export function compareTerms(a, b) {
  if (a === b) return 0;
  const byRank = Math.sign(rankOf(a) - rankOf(b));
  if (byRank !== 0) return byRank;
  switch (a.kind) {
    case 'Scalar': return compare(a.value, b.value);
    case 'Var': return compareStrings(a.name, b.name);
    case 'Ref': return compareTerms(a.head, b.head) || compareSeq(a.path, b.path);
    case 'ArrayTerm': return compareSeq(a.items, b.items);
    case 'SetTerm': return compareSeq(orderedSetItems(a.items), orderedSetItems(b.items));
    case 'ObjectTerm': return compareObjectTerms(a, b);
    case 'Call': return compareTerms(a.fn, b.fn) || compareSeq(a.args, b.args);
    case 'Template':
      return Math.sign((a.multiline ? 1 : 0) - (b.multiline ? 1 : 0)) || compareSeq(a.parts, b.parts, comparePart);
    case 'ArrayCompr':
    case 'ObjectCompr':
    case 'SetCompr': return compareCompr(a, b);
    default: return compareStrings(a.kind, b.kind) || compareStrings(a.text ?? '', b.text ?? '');
  }
}
