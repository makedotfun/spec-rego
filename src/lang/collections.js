// L014-collections: Array, object and set terms: `[…]`, `{k: v}`, `{a, b}`, `set()`, any value as a key, their
// elements evaluated (DESIGN.md "The parser" and "The AST"). A `|` after the first element hands the term to the
// comprehension leaf that owns it. Evaluation is the cartesian product of the elements' values, left to right: an
// element that is undefined makes the whole term undefined, an element with several values (a ref with an unbound
// variable) gives the term each combination. Set and object terms evaluate in term order (DESIGN.md "Where OPA
// v1.23.0 decides"): elements and entries run in compare() order of their terms, scalars before variables and refs,
// so of equal elements the one that sorts first stands, and an object keeps the first key's spelling with the last
// value in that order. A set keeps one of each equal element, composite elements included. The core evaluates
// collection terms itself, so this leaf's
// evaluators stand in front of it (core/eval.js intercept).

import { evaluate, intercept } from '../core/eval.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';
import { arrayOf, compare, compareStrings, objectOf, setOf } from '../core/value.js';

// The comprehension entry for `kind`, handed the first element already read; its leaf owns what follows the `|`.
function comprehension(p, kind, first, open) {
  const parse = syntaxOf('comprehension', kind);
  if (parse === undefined) p.fail('comprehensions are not supported here');
  return parse(p, first, open);
}

// The elements after the first: `, term` repeated, a trailing comma allowed, up to `close` (consumed).
function rest(p, close, read) {
  const out = [];
  while (p.accept(',')) {
    if (p.at(close)) break;
    out.push(read());
  }
  p.expect(close);
  return out;
}

// The first element, read so a following `|` is the comprehension separator and not set union: a head that stops
// before `|` (binding power 31, above `|` itself) is a comprehension head; anything else is read again as a whole
// term, so a relation or a union can still be an element (`[1 == 1, {1} | {2}, 3]` after the first).
function firstTerm(p) {
  const mark = p.mark();
  const head = p.parseTerm(31);
  if (p.at('|') || p.at(':')) return head;
  p.reset(mark);
  return p.parseTerm(0);
}

function parseArray(p, open) {
  if (p.accept(']')) return { kind: 'ArrayTerm', text: p.text(open), items: [] };
  const head = firstTerm(p);
  if (p.accept('|')) return comprehension(p, 'array', head, open);
  const items = [head, ...rest(p, ']', () => p.parseTerm(0))];
  return { kind: 'ArrayTerm', text: p.text(open), items };
}

function parseBrace(p, open) {
  if (p.accept('}')) return { kind: 'ObjectTerm', text: p.text(open), entries: [] };
  const head = firstTerm(p);
  if (p.accept(':')) {
    const first = [head, firstTerm(p)];
    if (p.accept('|')) return comprehension(p, 'object', first, open);
    const entry = () => {
      const key = p.parseTerm(0);
      p.expect(':');
      return [key, p.parseTerm(0)];
    };
    return { kind: 'ObjectTerm', text: p.text(open), entries: [first, ...rest(p, '}', entry)] };
  }
  if (p.accept('|')) return comprehension(p, 'set', head, open);
  const items = [head, ...rest(p, '}', () => p.parseTerm(0))];
  return { kind: 'SetTerm', text: p.text(open), items };
}

function parseEmptySet(p, open) {
  p.expect('(');
  p.expect(')');
  return { kind: 'SetTerm', text: p.text(open), items: [] };
}

// Each combination of the terms' values, in order, with the env that bound whatever they bound.
function* combinations(terms, env, at = 0, acc = []) {
  if (at === terms.length) {
    yield [acc, env];
    return;
  }
  for (const [value, next] of evaluate(terms[at], env)) {
    yield* combinations(terms, next, at + 1, [...acc, value]);
  }
}

// The rank of a term kind in term order: scalars (by value), then variables, refs, arrays, objects, sets, calls.
const RANK = { Scalar: 0, Var: 1, Ref: 2, ArrayTerm: 3, ObjectTerm: 4, SetTerm: 5, Call: 6 };

function compareSeq(a, b) {
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const c = termCompare(a[i], b[i]);
    if (c !== 0) return c;
  }
  return Math.sign(a.length - b.length);
}

// `items` sorted by the term order of `keyOf(item)`, equal keys keeping their source order.
function stableSortBy(items, keyOf) {
  return items
    .map((item, at) => [item, at])
    .sort((a, b) => termCompare(keyOf(a[0]), keyOf(b[0])) || a[1] - b[1])
    .map(([item]) => item);
}

const inTermOrder = (terms) => stableSortBy(terms, (term) => term);
const entriesInTermOrder = (entries) => stableSortBy(entries, ([key]) => key);

function termCompare(a, b) {
  const rank = (RANK[a.kind] ?? 7) - (RANK[b.kind] ?? 7);
  if (rank !== 0) return Math.sign(rank);
  switch (a.kind) {
    case 'Scalar':
      return compare(a.value, b.value);
    case 'Var':
      return compareStrings(a.name, b.name);
    case 'Ref':
      return compareStrings(a.head.name, b.head.name) || compareSeq(a.path, b.path);
    case 'ArrayTerm':
      return compareSeq(a.items, b.items);
    case 'SetTerm':
      return compareSeq(inTermOrder(a.items), inTermOrder(b.items));
    case 'ObjectTerm': {
      const [x, y] = [entriesInTermOrder(a.entries), entriesInTermOrder(b.entries)];
      const len = Math.min(x.length, y.length);
      for (let i = 0; i < len; i++) {
        const c = termCompare(x[i][0], y[i][0]) || termCompare(x[i][1], y[i][1]);
        if (c !== 0) return c;
      }
      return Math.sign(x.length - y.length);
    }
    case 'Call':
      return termCompare(a.fn, b.fn) || compareSeq(a.args, b.args);
    default:
      return compareStrings(a.text, b.text);
  }
}

function* evalArray(term, env) {
  for (const [items, next] of combinations(term.items, env)) yield [arrayOf(items), next];
}

function* evalSet(term, env) {
  for (const [items, next] of combinations(inTermOrder(term.items), env)) yield [setOf(items), next];
}

function* evalObject(term, env) {
  const entries = entriesInTermOrder(term.entries);
  const flat = entries.flatMap(([key, value]) => [key, value]);
  for (const [values, next] of combinations(flat, env)) {
    const pairs = entries.map((_, i) => [values[2 * i], values[2 * i + 1]]);
    yield [objectOf(pairs), next];
  }
}

defineSyntax('term', '[', parseArray);
defineSyntax('term', '{', parseBrace);
defineSyntax('term', 'set()', parseEmptySet);
defineNode('ArrayTerm', evalArray);
defineNode('ObjectTerm', evalObject);
defineNode('SetTerm', evalSet);
intercept('node', 'ArrayTerm', (term, env) => evalArray(term, env));
intercept('node', 'ObjectTerm', (term, env) => evalObject(term, env));
intercept('node', 'SetTerm', (term, env) => evalSet(term, env));
