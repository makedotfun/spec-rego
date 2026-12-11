// L014-collections: Array, object and set terms: `[…]`, `{k: v}`, `{a, b}`, `set()`, any value as a key, their
// elements evaluated. Its row is in DESIGN.md "Leaves". The parser core (the pipeline's, DESIGN.md "The parser")
// calls these parse functions from the `term` table and wraps the node they return in the ref suffixes that
// follow it, so a term's own parse function only reads its own brackets: it never applies `.name`, `[term]` or a
// call itself. Elements are full terms (the parser's parseTerm), so `[1 == 1]`, `[{"a": [x]}]` and nested
// collections parse. A `|` after the first element hands to the `comprehension` table, whose stubs throw their own
// leaf's not-implemented error. A leading comma is OPA's backwards-compatible `[, x, y]`; a trailing comma is
// allowed. Evaluation is lazy: an element that is undefined makes the whole term undefined, and an element that
// iterates (a ref with an unbound variable) makes the term take every combination of its elements' values.

import { arrayOf, objectOf, setOf } from '../core/value.js';
import { evaluate } from '../core/eval.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';

// The source text of the node starting at `open`: the pipeline's parser
// names it `text` (DESIGN.md), this tree's own parser `textFrom`.
const textOf = (p, open) => (typeof p.textFrom === 'function' ? p.textFrom(open) : p.text(open));

// Whether the token the parser is looking at is adjacent to the one before
// it: the pipeline's parser has `adjacent()`, this tree's own parser keeps
// the last token it read in `last`. `set ()` is no empty set in OPA v1.23.0.
const isAdjacent = (p) => (typeof p.adjacent === 'function'
  ? p.adjacent()
  : (p.last !== null && p.last !== undefined && p.peek().start === p.last.end));

// The `comprehension` table's entry of `kind`, called with the first element
// read: the array, set and object comprehensions are later leaves, so their
// stubs throw their own leaf's not-implemented error.
function comprehension(p, kind, first, open) {
  const fn = syntaxOf('comprehension', kind);
  if (fn === undefined) p.fail('comprehensions are not supported here');
  return fn(p, first, open);
}

// The rest of an array after its first element (or after a leading comma):
// more elements, each a full term, separated by commas; a trailing comma is
// allowed. Anything else is a parse error.
function arrayRest(p, open, items) {
  for (;;) {
    if (p.accept(']')) return { kind: 'ArrayTerm', items, text: textOf(p, open) };
    if (!p.accept(',')) p.fail('expected , or ]');
    if (p.accept(']')) return { kind: 'ArrayTerm', items, text: textOf(p, open) };
    items.push(p.parseTerm(0));
  }
}

// The rest of an object after its first entry: more `key: value` pairs,
// each a full term, separated by commas; a trailing comma is allowed.
function objectRest(p, open, entries) {
  for (;;) {
    if (p.accept('}')) return { kind: 'ObjectTerm', entries, text: textOf(p, open) };
    if (!p.accept(',')) p.fail('expected , or }');
    if (p.accept('}')) return { kind: 'ObjectTerm', entries, text: textOf(p, open) };
    const key = p.parseTerm(0);
    p.expect(':');
    entries.push([key, p.parseTerm(0)]);
  }
}

// The rest of a set after its first element: more elements, each a full
// term, separated by commas; a trailing comma is allowed.
function setRest(p, open, items) {
  for (;;) {
    if (p.accept('}')) return { kind: 'SetTerm', items, text: textOf(p, open) };
    if (!p.accept(',')) p.fail('expected , or }');
    if (p.accept('}')) return { kind: 'SetTerm', items, text: textOf(p, open) };
    items.push(p.parseTerm(0));
  }
}

// `[` ... `]`: an array term. The open bracket may already be consumed (the
// pipeline's parser hands the parse function the bracket token after
// consuming it); this tree's own parser does not, so consume it when it is
// still the token under the cursor.
function parseArray(p, open) {
  if (p.peek() === open) p.next();
  if (p.accept(']')) return { kind: 'ArrayTerm', items: [], text: textOf(p, open) };
  // A leading comma is OPA's backwards-compatible `[, x, y]`: an element
  // must follow it, so `[,]` is a parse error, as OPA v1.23.0 reports.
  if (p.accept(',')) return arrayRest(p, open, [p.parseTerm(0)]);
  const first = p.parseTerm(0);
  if (p.accept('|')) return comprehension(p, 'array', first, open);
  return arrayRest(p, open, [first]);
}

// `{` ... `}`: an object term when the first element is followed by `:`, a
// set term otherwise. The open brace may already be consumed, as for `[`.
function parseBrace(p, open) {
  if (p.peek() === open) p.next();
  if (p.accept('}')) return { kind: 'ObjectTerm', entries: [], text: textOf(p, open) };
  if (p.accept(',')) return braceAfterComma(p, open);
  const first = p.parseTerm(0);
  if (p.accept(':')) {
    const value = p.parseTerm(0);
    if (p.accept('|')) return comprehension(p, 'object', [first, value], open);
    return objectRest(p, open, [[first, value]]);
  }
  if (p.accept('|')) return comprehension(p, 'set', first, open);
  return setRest(p, open, [first]);
}

// `{` after a leading comma: no comprehension follows, so the first element
// decides object or set on its own, as OPA v1.23.0 does.
function braceAfterComma(p, open) {
  const first = p.parseTerm(0);
  if (p.accept(':')) return objectRest(p, open, [[first, p.parseTerm(0)]]);
  return setRest(p, open, [first]);
}

// `set()`: the empty set, three adjacent tokens. The `set` token may
// already be consumed (the pipeline's parser hands it after consuming it).
function parseSet(p, open) {
  if (p.peek() === open) p.next();
  if (!isAdjacent(p)) p.fail('set() must be written without a space');
  p.expect('(');
  p.expect(')');
  return { kind: 'SetTerm', items: [], text: textOf(p, open) };
}

// Every [values, env] of `terms` from `idx` on, in order: an element that
// is undefined yields nothing, so the whole term is undefined; an element
// that iterates yields every combination.
function* evalItems(terms, idx, acc, env) {
  if (idx === terms.length) {
    yield [acc, env];
    return;
  }
  for (const [value, nextEnv] of evaluate(terms[idx], env)) {
    yield* evalItems(terms, idx + 1, [...acc, value], nextEnv);
  }
}

// Every [pairs, env] of `entries` from `idx` on, in order: each key is
// evaluated before its value, and a later pair with an equal key stands.
function* evalEntries(entries, idx, acc, env) {
  if (idx === entries.length) {
    yield [acc, env];
    return;
  }
  const [keyTerm, valueTerm] = entries[idx];
  for (const [key, keyEnv] of evaluate(keyTerm, env)) {
    for (const [value, nextEnv] of evaluate(valueTerm, keyEnv)) {
      yield* evalEntries(entries, idx + 1, [...acc, [key, value]], nextEnv);
    }
  }
}

function* evalArray(node, env) {
  for (const [values, nextEnv] of evalItems(node.items, 0, [], env)) {
    yield [arrayOf(values), nextEnv];
  }
}

function* evalObject(node, env) {
  for (const [pairs, nextEnv] of evalEntries(node.entries, 0, [], env)) {
    yield [objectOf(pairs), nextEnv];
  }
}

function* evalSet(node, env) {
  for (const [values, nextEnv] of evalItems(node.items, 0, [], env)) {
    yield [setOf(values), nextEnv];
  }
}

defineSyntax('term', '[', parseArray);
defineSyntax('term', '{', parseBrace);
defineSyntax('term', 'set()', parseSet);
defineNode('ArrayTerm', evalArray);
defineNode('ObjectTerm', evalObject);
defineNode('SetTerm', evalSet);
