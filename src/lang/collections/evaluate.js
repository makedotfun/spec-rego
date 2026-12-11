// L014-collections, evaluation: array, object and set terms (DESIGN.md "Where OPA v1.23.0 decides"). An array's
// elements evaluate in source order; a set's elements and an object's entries evaluate in compare() order of their
// terms (scalars before refs, refs by path), so of equal elements the one that sorts first stands, and an object
// keeps the first key's spelling with the last value. An element that is undefined makes the whole term undefined;
// an element that iterates makes the term take each combination of its elements' values.

import { evaluate } from '../../core/eval.js';
import { RegoObject, arrayOf, compare, compareStrings, keyOf, setOf, typeName } from '../../core/value.js';

const SCALAR_ORDER = { null: 0, boolean: 1, number: 2, string: 3 };
const KIND_ORDER = {
  ArrayTerm: 4, ObjectTerm: 5, SetTerm: 6, Var: 7, Ref: 8, Call: 9,
  ArrayCompr: 10, SetCompr: 11, ObjectCompr: 12, Template: 13,
};

function rankOf(term) {
  return term.kind === 'Scalar' ? SCALAR_ORDER[typeName(term.value)] : (KIND_ORDER[term.kind] ?? 14);
}

function compareTerms(a, b) {
  const ra = rankOf(a);
  const rb = rankOf(b);
  if (ra !== rb) return ra < rb ? -1 : 1;
  switch (a.kind) {
    case 'Scalar':
      return compare(a.value, b.value);
    case 'Var':
      return compareStrings(a.name, b.name);
    case 'Ref': {
      const head = compareTerms(a.head, b.head);
      return head !== 0 ? head : compareTermLists(a.path, b.path);
    }
    case 'Call': {
      const fn = compareTerms(a.fn, b.fn);
      return fn !== 0 ? fn : compareTermLists(a.args, b.args);
    }
    case 'ObjectTerm': {
      const len = Math.min(a.entries.length, b.entries.length);
      for (let i = 0; i < len; i++) {
        const c = compareTerms(a.entries[i][0], b.entries[i][0]) || compareTerms(a.entries[i][1], b.entries[i][1]);
        if (c !== 0) return c;
      }
      return Math.sign(a.entries.length - b.entries.length);
    }
    default:
      return compareTermLists(a.items ?? [], b.items ?? []);
  }
}

function compareTermLists(a, b) {
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const c = compareTerms(a[i], b[i]);
    if (c !== 0) return c;
  }
  return Math.sign(a.length - b.length);
}

// The terms in evaluation order: a stable sort, so terms that compare equal keep their source order.
function inTermOrder(terms) {
  return terms
    .map((term, index) => ({ term, index }))
    .sort((x, y) => compareTerms(x.term, y.term) || x.index - y.index)
    .map((entry) => entry.term);
}

function* combinations(terms, env) {
  if (terms.length === 0) {
    yield [[], env];
    return;
  }
  const [head, ...tail] = terms;
  for (const [value, bound] of evaluate(head, env)) {
    for (const [rest, last] of combinations(tail, bound)) yield [[value, ...rest], last];
  }
}

/** The [array, env] pairs of an ArrayTerm: its items' values in source order. */
export function* evalArrayTerm(term, env) {
  for (const [values, next] of combinations(term.items, env)) yield [arrayOf(values), next];
}

/** The [set, env] pairs of a SetTerm: its items evaluated in term order, equal elements one. */
export function* evalSetTerm(term, env) {
  for (const [values, next] of combinations(inTermOrder(term.items), env)) yield [setOf(values), next];
}

/** The [object, env] pairs of an ObjectTerm: entries in their keys' term order, first key spelling, last value. */
export function* evalObjectTerm(term, env) {
  const entries = term.entries
    .map((entry, index) => ({ entry, index }))
    .sort((x, y) => compareTerms(x.entry[0], y.entry[0]) || x.index - y.index)
    .map((x) => x.entry);
  const flat = entries.flatMap(([key, value]) => [key, value]);
  for (const [values, next] of combinations(flat, env)) {
    const byKey = new Map();
    for (let i = 0; i < values.length; i += 2) {
      const k = keyOf(values[i]);
      const held = byKey.get(k);
      byKey.set(k, Object.freeze([held === undefined ? values[i] : held[0], values[i + 1]]));
    }
    yield [new RegoObject(byKey), next];
  }
}
