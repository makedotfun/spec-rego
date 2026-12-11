// L014-collections: array, object and set terms (DESIGN.md "The parser", "The AST" and "Where OPA v1.23.0
// decides"). `[a, b]`, `{k: v}`, `{a, b}`, `{}` (the empty object) and `set()` (the empty set); any value may be
// an object key or a set element, composites included, and every element is evaluated, so a term takes as many
// values as its elements' combinations give it and is undefined when an element is.
//
// OPA keeps a set's elements and an object's entries sorted by its term order (ast.Compare: null < boolean <
// number < string < var < ref < array < object < set < comprehensions < call, then within the kind), and
// evaluates them in that order, not source order. An element or key term repeated in that order is one entry:
// a set keeps the first, an object the first key term with the last value term. Of equal values reached by
// different terms, the one evaluated first stands in a set, and an object keeps the first key's spelling with
// the last value (`{1.0: "a", 1: "b"}` is `{1.0: "b"}`); duplicate keys are no conflict. An array keeps
// source order. The first element of a bracketed term is read up to a `|`, which is handed to the
// comprehension leaves; a later element may itself be a union.

import { evaluate, intercept } from '../core/eval.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';
import { INFIX } from '../core/syntax.js';
import { arrayOf, compare, compareStrings, objectOf, setOf } from '../core/value.js';

// ---- OPA's term order ----

const RANK = {
  Var: 4, Ref: 5, ArrayTerm: 6, ObjectTerm: 7, SetTerm: 8,
  ArrayCompr: 9, ObjectCompr: 10, SetCompr: 11, Template: 12, Call: 13,
};

function rankOf(term) {
  if (term.kind !== 'Scalar') return RANK[term.kind] ?? 14;
  if (term.value === null) return 0;
  if (term.value === true || term.value === false) return 1;
  return typeof term.value === 'string' ? 3 : 2;
}

function compareSeq(xs, ys) {
  const len = Math.min(xs.length, ys.length);
  for (let i = 0; i < len; i += 1) {
    const c = compareTerms(xs[i], ys[i]);
    if (c !== 0) return c;
  }
  return Math.sign(xs.length - ys.length);
}

const sortedItems = (items) => [...items].sort(compareTerms);
const sortedEntries = (entries) => [...entries].sort((a, b) => compareTerms(a[0], b[0]));

function compareEntries(xs, ys) {
  const a = sortedEntries(xs);
  const b = sortedEntries(ys);
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i += 1) {
    const c = compareTerms(a[i][0], b[i][0]) || compareTerms(a[i][1], b[i][1]);
    if (c !== 0) return c;
  }
  return Math.sign(a.length - b.length);
}

function compareTerms(a, b) {
  if (a === b) return 0;
  const rank = rankOf(a) - rankOf(b);
  if (rank !== 0) return Math.sign(rank);
  switch (a.kind) {
    case 'Scalar': return compare(a.value, b.value);
    case 'Var': return compareStrings(a.name, b.name);
    case 'Ref': return compareSeq([a.head, ...a.path], [b.head, ...b.path]);
    case 'ArrayTerm': return compareSeq(a.items, b.items);
    case 'SetTerm': return compareSeq(sortedItems(a.items), sortedItems(b.items));
    case 'ObjectTerm': return compareEntries(a.entries, b.entries);
    case 'Call': return compareTerms(a.fn, b.fn) || compareSeq(a.args, b.args);
    case 'ObjectCompr': return compareTerms(a.key, b.key) || compareTerms(a.value, b.value)
      || Math.sign(a.body.length - b.body.length);
    case 'ArrayCompr':
    case 'SetCompr': return compareTerms(a.term, b.term) || Math.sign(a.body.length - b.body.length);
    default: return compareStrings(a.text ?? '', b.text ?? '');
  }
}

// A set's elements in term order, a repeated term once (the first stands).
function setItems(items) {
  if (items.every((item, i) => i === 0 || compareTerms(items[i - 1], item) < 0)) return items;
  const out = [];
  for (const item of items) {
    if (!out.some((seen) => compareTerms(seen, item) === 0)) out.push(item);
  }
  return out.sort(compareTerms);
}

// An object's entries in key term order, a repeated key term once (first key, last value).
function objectEntries(entries) {
  if (entries.every((entry, i) => i === 0 || compareTerms(entries[i - 1][0], entry[0]) < 0)) return entries;
  const out = [];
  for (const [key, value] of entries) {
    const at = out.findIndex(([seen]) => compareTerms(seen, key) === 0);
    if (at === -1) out.push([key, value]);
    else out[at] = [out[at][0], value];
  }
  return out.sort((a, b) => compareTerms(a[0], b[0]));
}

// ---- parsing ----

function callOf(name, infix, left, right, text) {
  const fn = { kind: 'Ref', text: name, head: { kind: 'Var', name, text: name }, path: [] };
  return { kind: 'Call', text, fn, args: [left, right], target: null, infix };
}

// The first element of a bracketed term, read up to a top-level `|` (the comprehension separator, never the
// union operator there): `in` and the relations bind looser than `|` and are still read, their right side
// likewise stopping at the bar. Tighter operators (`&`, arithmetic) are the parser core's, at power 31 up.
function parseHead(p, minPower = 10) {
  const start = p.peek();
  let left = p.parseTerm(31);
  for (;;) {
    const tok = p.peek();
    const info = tok.type === 'punct' || tok.type === 'keyword' ? INFIX[tok.value] : undefined;
    if (info === undefined || info.power > 20 || info.power < minPower) return left;
    p.next();
    const right = parseHead(p, info.power + 1);
    left = callOf(info.builtin, tok.value, left, right, p.text(start));
  }
}

function comprehension(p, kind, first, open) {
  const parse = syntaxOf('comprehension', kind);
  if (parse === undefined) p.fail('comprehensions are not supported here');
  return parse(p, first, open);
}

// The elements after the first, up to `close` (consumed); a trailing comma is allowed.
function parseRest(p, close, read) {
  const out = [];
  while (p.accept(',')) {
    if (p.accept(close)) return out;
    out.push(read());
  }
  p.expect(close);
  return out;
}

function parseArray(p, open) {
  if (p.accept(']')) return { kind: 'ArrayTerm', text: p.text(open), items: [] };
  const first = parseHead(p);
  if (p.accept('|')) return comprehension(p, 'array', first, open);
  const items = [first, ...parseRest(p, ']', () => p.parseTerm(0))];
  return { kind: 'ArrayTerm', text: p.text(open), items };
}

function parseObjectRest(p, open, first, firstValue) {
  const read = () => {
    const key = p.parseTerm(0);
    p.expect(':');
    return [key, p.parseTerm(0)];
  };
  const entries = [[first, firstValue], ...parseRest(p, '}', read)];
  return { kind: 'ObjectTerm', text: p.text(open), entries: objectEntries(entries) };
}

function parseBrace(p, open) {
  if (p.accept('}')) return { kind: 'ObjectTerm', text: p.text(open), entries: [] };
  const first = parseHead(p);
  if (p.accept(':')) {
    const value = parseHead(p);
    if (p.accept('|')) return comprehension(p, 'object', [first, value], open);
    return parseObjectRest(p, open, first, value);
  }
  if (p.accept('|')) return comprehension(p, 'set', first, open);
  const items = [first, ...parseRest(p, '}', () => p.parseTerm(0))];
  return { kind: 'SetTerm', text: p.text(open), items: setItems(items) };
}

function parseEmptySet(p, tok) {
  p.expect('(');
  p.expect(')');
  return { kind: 'SetTerm', text: p.text(tok), items: [] };
}

// ---- evaluation ----

// Every [values, env] of `terms` evaluated left to right, each in the env the ones before it bound:
// the cartesian product, lazily, backtracking as iteration.
function* evalTerms(terms, env) {
  if (terms.length === 0) {
    yield [[], env];
    return;
  }
  const iters = [evaluate(terms[0], env)[Symbol.iterator]()];
  const values = [];
  const envs = [env];
  let at = 0;
  try {
    while (at >= 0) {
      const step = iters[at].next();
      if (step.done) {
        at -= 1;
      } else {
        [values[at], envs[at + 1]] = step.value;
        if (at === terms.length - 1) yield [[...values], envs[at + 1]];
        else {
          at += 1;
          iters[at] = evaluate(terms[at], envs[at])[Symbol.iterator]();
        }
      }
    }
  } finally {
    for (const iter of iters) iter.return?.();
  }
}

function* evalArray(term, env) {
  for (const [values, e] of evalTerms(term.items, env)) yield [arrayOf(values), e];
}

function* evalSet(term, env) {
  for (const [values, e] of evalTerms(setItems(term.items), env)) yield [setOf(values), e];
}

function* evalObject(term, env) {
  const entries = objectEntries(term.entries);
  for (const [values, e] of evalTerms(entries.flat(), env)) {
    const pairs = entries.map((_, i) => [values[2 * i], values[2 * i + 1]]);
    yield [objectOf(pairs), e];
  }
}

defineSyntax('term', '[', parseArray);
defineSyntax('term', '{', parseBrace);
defineSyntax('term', 'set()', parseEmptySet);
defineNode('ArrayTerm', evalArray);
defineNode('ObjectTerm', evalObject);
defineNode('SetTerm', evalSet);

// The core evaluator builds collection values itself, without their term order and with no composite set
// element; this leaf's evaluators stand in front of it.
intercept('node', 'ArrayTerm', (term, env) => evalArray(term, env));
intercept('node', 'ObjectTerm', (term, env) => evalObject(term, env));
intercept('node', 'SetTerm', (term, env) => evalSet(term, env));
