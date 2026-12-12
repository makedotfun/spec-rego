// L014-collections: array, object and set terms. The parser core hands `[`, `{` and `set()` here; a `|` after the
// first element (or the first key/value pair) is a comprehension, so it is handed to that leaf's entry in the
// comprehension table. Evaluation builds the core values: an array keeps its elements in source order, a set
// holds each distinct element once (composites included), and an object may key on any value. An array's
// elements run in source order; a set's elements and an object's entries run in term order (below), so of two
// equal elements the one that sorts first stands, and an object keeps the first key's spelling with the last
// value. A ref inside an element binds its variables for the elements after it, and an undefined element makes
// the whole term undefined. A set term holds no two term-equal elements and an object term no two term-equal
// keys, as OPA's parser builds them: of a repeated set element the first stands, and of a repeated object key
// the first key stands with the last value, the earlier values never evaluated.

import { evaluate, intercept } from '../core/eval.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';
import { arrayOf, compare, compareStrings, objectOf, setOf, typeName } from '../core/value.js';

// Term order is OPA's ast.Compare order of terms, which is not the value order: scalars first, then a variable,
// then a ref, and only then an array, object or set term, then a call, then anything else (a comprehension, a
// template). So `{data.x, [1.0]}` with `data.x` equal to `[1]` is `{[1]}`, the ref sorting before the array
// term, and `{[data.x], [1.0]}` is `{[1.0]}`, the number sorting before the ref inside the array terms.
const SCALAR_RANK = { null: 0, boolean: 1, number: 2, string: 3 };
const TERM_RANK = { Var: 4, Ref: 5, ArrayTerm: 6, ObjectTerm: 7, SetTerm: 8, Call: 9 };

function termRank(term) {
  if (term.kind === 'Scalar') return SCALAR_RANK[typeName(term.value)];
  return TERM_RANK[term.kind] ?? 10;
}

function compareTermLists(a, b) {
  const shared = Math.min(a.length, b.length);
  for (let i = 0; i < shared; i += 1) {
    const order = compareTerms(a[i], b[i]);
    if (order !== 0) return order;
  }
  return Math.sign(a.length - b.length);
}

function sortedTerms(terms) {
  return [...terms].sort(compareTerms);
}

// A set term's elements with no two term-equal, the first of a repeated element standing.
function dedupeTerms(terms) {
  const out = [];
  for (const term of terms) {
    if (!out.some((kept) => compareTerms(kept, term) === 0)) out.push(term);
  }
  return out;
}

// An object term's entries with no two term-equal keys: the first key stands, with the last value.
function dedupeEntries(entries) {
  const out = [];
  for (const [key, value] of entries) {
    const at = out.findIndex(([kept]) => compareTerms(kept, key) === 0);
    if (at === -1) out.push([key, value]);
    else out[at] = [out[at][0], value];
  }
  return out;
}

// An object term's entries in key order, each entry its key then its value, as values compare.
function compareObjectTerms(a, b) {
  const left = dedupeEntries(a.entries).sort((x, y) => compareTerms(x[0], y[0]));
  const right = dedupeEntries(b.entries).sort((x, y) => compareTerms(x[0], y[0]));
  const shared = Math.min(left.length, right.length);
  for (let i = 0; i < shared; i += 1) {
    const byKey = compareTerms(left[i][0], right[i][0]);
    if (byKey !== 0) return byKey;
    const byValue = compareTerms(left[i][1], right[i][1]);
    if (byValue !== 0) return byValue;
  }
  return Math.sign(left.length - right.length);
}

// compareTerms(a, b): -1, 0 or 1, the order a set's elements and an object's keys are evaluated in. Scalars
// compare by value (so `1.0` and `1` tie and keep their source order under a stable sort), collections term by
// term, variables by name, refs by head then path, calls by function then arguments.
function compareTerms(a, b) {
  const rank = termRank(a) - termRank(b);
  if (rank !== 0) return Math.sign(rank);
  if (a.kind === 'Scalar') return compare(a.value, b.value);
  if (a.kind === 'ArrayTerm') return compareTermLists(a.items, b.items);
  if (a.kind === 'SetTerm') {
    return compareTermLists(sortedTerms(dedupeTerms(a.items)), sortedTerms(dedupeTerms(b.items)));
  }
  if (a.kind === 'ObjectTerm') return compareObjectTerms(a, b);
  if (a.kind === 'Var') return compareStrings(a.name, b.name);
  if (a.kind === 'Ref') {
    const byHead = compareTerms(a.head, b.head);
    return byHead !== 0 ? byHead : compareTermLists(a.path, b.path);
  }
  if (a.kind === 'Call') {
    const byFn = compareTerms(a.fn, b.fn);
    return byFn !== 0 ? byFn : compareTermLists(a.args, b.args);
  }
  return compareStrings(a.text, b.text);
}

// The values of `terms` under `env`, each with the env its evaluation bound, in term order.
function* evalTerms(terms, env, index = 0, acc = []) {
  if (index === terms.length) {
    yield [acc, env];
    return;
  }
  for (const [value, next] of evaluate(terms[index], env)) {
    yield* evalTerms(terms, next, index + 1, [...acc, value]);
  }
}

function* evalArray(term, env) {
  for (const [values, next] of evalTerms(term.items, env)) yield [arrayOf(values), next];
}

function* evalSet(term, env) {
  for (const [values, next] of evalTerms(sortedTerms(dedupeTerms(term.items)), env)) yield [setOf(values), next];
}

function* evalObject(term, env) {
  const entries = dedupeEntries(term.entries).sort((a, b) => compareTerms(a[0], b[0]));
  const flat = entries.flatMap(([key, value]) => [key, value]);
  for (const [values, next] of evalTerms(flat, env)) {
    const pairs = [];
    for (let i = 0; i < values.length; i += 2) pairs.push([values[i], values[i + 1]]);
    yield [objectOf(pairs), next];
  }
}

function comprehension(p, kind, first, tok) {
  const parse = syntaxOf('comprehension', kind);
  if (parse === undefined) p.fail('comprehensions are not supported here');
  return parse(p, first, tok);
}

// `[` is consumed; the items, or an array comprehension when a `|` follows the first item.
function parseArray(p, tok) {
  if (p.accept(']')) return { kind: 'ArrayTerm', text: p.text(tok), items: [] };
  const first = p.parseTerm(0);
  if (p.accept('|')) return comprehension(p, 'array', first, tok);
  const items = [first];
  while (p.accept(',')) {
    if (p.accept(']')) return { kind: 'ArrayTerm', text: p.text(tok), items };
    items.push(p.parseTerm(0));
  }
  p.expect(']');
  return { kind: 'ArrayTerm', text: p.text(tok), items };
}

// The entries after the first pair of an object term, `{` and that pair already read.
function parseObjectRest(p, tok, entries) {
  while (p.accept(',')) {
    if (p.accept('}')) return { kind: 'ObjectTerm', text: p.text(tok), entries };
    const key = p.parseTerm(0);
    p.expect(':');
    entries.push([key, p.parseTerm(0)]);
  }
  p.expect('}');
  return { kind: 'ObjectTerm', text: p.text(tok), entries };
}

// The items after the first of a set term, `{` and that item already read.
function parseSetRest(p, tok, items) {
  while (p.accept(',')) {
    if (p.accept('}')) return { kind: 'SetTerm', text: p.text(tok), items };
    items.push(p.parseTerm(0));
  }
  p.expect('}');
  return { kind: 'SetTerm', text: p.text(tok), items };
}

// `{` is consumed: `{}` is the empty object, `{k: v, ...}` an object, `{a, b, ...}` a set, and a `|` after the
// first item or pair a set or object comprehension.
function parseBrace(p, tok) {
  if (p.accept('}')) return { kind: 'ObjectTerm', text: p.text(tok), entries: [] };
  const first = p.parseTerm(0);
  if (p.accept(':')) {
    const value = p.parseTerm(0);
    if (p.accept('|')) return comprehension(p, 'object', [first, value], tok);
    return parseObjectRest(p, tok, [[first, value]]);
  }
  if (p.accept('|')) return comprehension(p, 'set', first, tok);
  return parseSetRest(p, tok, [first]);
}

// `set` is consumed and the parser core has seen the `()` after it: the empty set.
function parseEmptySet(p, tok) {
  p.expect('(');
  p.expect(')');
  return { kind: 'SetTerm', text: p.text(tok), items: [] };
}

defineSyntax('term', '[', parseArray);
defineSyntax('term', '{', parseBrace);
defineSyntax('term', 'set()', parseEmptySet);
defineNode('ArrayTerm', evalArray);
defineNode('ObjectTerm', evalObject);
defineNode('SetTerm', evalSet);

// The evaluation core builds collection values itself and leaves composite set elements out, so this leaf's
// evaluators stand in front of it for the three kinds it owns.
intercept('node', 'ArrayTerm', (term, env) => evalArray(term, env));
intercept('node', 'ObjectTerm', (term, env) => evalObject(term, env));
intercept('node', 'SetTerm', (term, env) => evalSet(term, env));
