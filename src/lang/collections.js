// L014-collections: Array, object and set terms: `[…]`, `{k: v}`, `{a, b}`, `set()`, any value as a key, their
// elements evaluated. Its row is in DESIGN.md "Leaves".
//
// The parse functions follow OPA v1.23.0's parseArray/parseSetOrObject: the first element is read as one operand, so
// a `|` after it is the comprehension separator, and only a failed body, or no entry yet, falls back to re-reading
// the whole literal with full infix terms, where `|` is the `or` call. A leading comma is allowed, as OPA allows
// it. `{}` is the empty object; the empty set is the three tokens `set` `(` `)`, which the parser core spots.
// The node evaluators follow DESIGN.md "Where OPA decides": a set's and an object's elements run in term order —
// scalars by value, then variables by name, refs by path, calls, then composite terms — so of equal elements the
// one that sorts first stands, and an object keeps the first key's spelling with the last value. An array keeps
// its source order. A term that yields no value leaves the whole composite undefined.
// Convention for the `object` comprehension entry: its `first` is the `[key, value]` pair just read.

import { evaluate } from '../core/eval.js';
import { CODES, RegoError } from '../core/errors.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';
import { TERM_POWER } from '../core/syntax.js';
import { compareTerms } from '../core/term-order.js';
import { arrayOf, keyOf, objectOf, setOf } from '../core/value.js';

// Node evaluators
/** The `[values, env]` pairs of `terms` evaluated left to right under `env`, every combination. */
function* combinations(terms, env) {
  if (terms.length === 0) {
    yield [[], env];
    return;
  }
  const [first, ...rest] = terms;
  for (const [value, next] of evaluate(first, env)) {
    for (const [values, last] of combinations(rest, next)) {
      yield [[value, ...values], last];
    }
  }
}

/** An array term: its items in source order, every combination of their values. */
function* evaluateArray(node, env) {
  for (const [values, next] of combinations(node.items, env)) {
    yield [arrayOf(values), next];
  }
}

/** A set term: its items in term order, so of equal elements the one that sorts first stands. */
function* evaluateSet(node, env) {
  const items = [...node.items].sort(compareTerms);
  for (const [values, next] of combinations(items, env)) {
    yield [setOf(values), next];
  }
}

/** An object term: its entries in term order of their keys, so the first key's spelling stands with the last
 *  value: equal keys merge here (objectOf keeps the later pair whole), first key kept, last value kept. */
function* evaluateObject(node, env) {
  const entries = [...node.entries].sort((x, y) => compareTerms(x[0], y[0]));
  const terms = entries.flatMap(([key, value]) => [key, value]);
  for (const [values, next] of combinations(terms, env)) {
    const merged = new Map();
    for (let i = 0; i < values.length; i += 2) {
      const key = keyOf(values[i]);
      const pair = merged.get(key);
      if (pair === undefined) merged.set(key, [values[i], values[i + 1]]);
      else pair[1] = values[i + 1];
    }
    yield [objectOf([...merged.values()]), next];
  }
}

/** Tries the `comprehension` table's `kind` entry for `first` at the `|`; returns its node, or null to fall back
 *  to a plain literal. A missing entry is a plain fallback; a failed body is one only when `commaOnly` is false,
 *  or when a `,` follows it (OPA's parseArray/parseSet); any other failure is the parse error it is. */
const tryComprehension = (p, kind, first, open, commaOnly) => {
  const parse = syntaxOf('comprehension', kind);
  if (parse === undefined) return null;
  let node;
  try {
    node = parse(p, first, open);
  } catch (e) {
    if (e instanceof RegoError && e.code === CODES.parse && (!commaOnly || p.at(','))) return null;
    // A stub leaf throws not-implemented without reading a token: `|` still ahead means no entry yet, fall back.
    if (e instanceof RegoError && e.code === CODES.notImplemented && p.at('|')) return null;
    throw e;
  }
  if (node === null || node === undefined) {
    if (!commaOnly || p.at(',')) return null;
    p.fail(`non-terminated ${kind} comprehension`);
  }
  return node;
};

/** The terms of a list up to `end` (not consumed): `items` already read, each further term a full infix term. */
const parseTermList = (p, end, items) => {
  while (!p.at(end)) {
    items.push(p.parseTerm());
    if (p.at(end)) break;
    if (!p.at(',')) p.fail(`expected "," or "${end}"`);
    p.next();
  }
  return items;
};

/** The `[key, value]` pairs of an object up to `end` (not consumed): `pairs` already read. */
const parseTermPairList = (p, end, pairs) => {
  while (!p.at(end)) {
    const key = p.parseTerm();
    p.expect(':');
    const val = p.parseTerm();
    pairs.push([key, val]);
    if (p.at(end)) break;
    if (!p.at(',')) p.fail(`expected "," or "${end}"`);
    p.next();
  }
  return pairs;
};

/** After a `|` whose comprehension attempt failed or was skipped: re-read the literal as plain terms. */
const parsePlainList = (p, mark, end, kind, open) => {
  p.reset(mark);
  const items = parseTermList(p, end, []);
  p.expect(end);
  return { kind, text: p.text(open), items };
};

/** After the opener: a leading comma bars a comprehension; then the first element, read as one operand. */
const readFirst = (p) => {
  let potentialComprehension = true;
  if (p.at(',')) {
    potentialComprehension = false;
    p.next();
  }
  const mark = p.mark();
  return [p.parseTerm(TERM_POWER), potentialComprehension, mark];
};

// Parse functions
/** The `term` table's `[` entry: an array term, or an array comprehension after the first element. The core has
 *  consumed the `[` and hands it as `open`. */
const parseArray = (p, open) => {
  if (p.at(']')) { p.next(); return { kind: 'ArrayTerm', text: p.text(open), items: [] }; }
  const [head, potentialComprehension, mark] = readFirst(p);
  if (p.at(']')) {
    p.next();
    return { kind: 'ArrayTerm', text: p.text(open), items: [head] };
  }
  if (p.at(',')) {
    p.next();
    const items = parseTermList(p, ']', [head]);
    p.expect(']');
    return { kind: 'ArrayTerm', text: p.text(open), items };
  }
  if (p.at('|')) {
    if (potentialComprehension) {
      const node = tryComprehension(p, 'array', head, open, true);
      if (node !== null) return node;
    }
    return parsePlainList(p, mark, ']', 'ArrayTerm', open);
  }
  return parsePlainList(p, mark, ']', 'ArrayTerm', open);
};

/** A set's tail after its head: `}`, more terms, or a comprehension after the first element. */
const parseSet = (p, mark, head, potentialComprehension, open) => {
  if (p.at('}')) {
    p.next();
    return { kind: 'SetTerm', text: p.text(open), items: [head] };
  }
  if (p.at(',')) {
    p.next();
    const items = parseTermList(p, '}', [head]);
    p.expect('}');
    return { kind: 'SetTerm', text: p.text(open), items };
  }
  if (p.at('|')) {
    if (potentialComprehension) {
      const node = tryComprehension(p, 'set', head, open, true);
      if (node !== null) return node;
    }
    return parsePlainList(p, mark, '}', 'SetTerm', open);
  }
  p.fail('non-terminated set');
};

/** An object's tail after its first pair: `}`, more pairs, or a comprehension after the pair. */
const parseObjectFinish = (p, key, val, potentialComprehension, open) => {
  if (p.at('}')) {
    p.next();
    return { kind: 'ObjectTerm', text: p.text(open), entries: [[key, val]] };
  }
  if (p.at('|')) {
    if (!potentialComprehension) p.fail('non-terminated object');
    const node = tryComprehension(p, 'object', [key, val], open, false);
    if (node !== null) return node;
    return null;
  }
  if (p.at(',')) {
    p.next();
    const entries = parseTermPairList(p, '}', [[key, val]]);
    p.expect('}');
    return { kind: 'ObjectTerm', text: p.text(open), entries };
  }
  p.fail('non-terminated object');
};

/** An object after its first key and the `:`: the value, then its tail. */
const parseObject = (p, head, potentialComprehension, open) => {
  p.expect(':');
  const mark = p.mark();
  const val = p.parseTerm(TERM_POWER);
  if (potentialComprehension && (p.at('}') || p.at(',') || p.at('|'))) {
    const node = parseObjectFinish(p, head, val, true, open);
    if (node !== null) return node;
  }
  p.reset(mark);
  const full = p.parseTerm();
  if (p.at('}') || p.at(',')) return parseObjectFinish(p, head, full, false, open);
  p.fail('non-terminated object');
};

/** The `term` table's `{` entry: an object term, or a set term, or a comprehension after the first element. The
 *  core has consumed the `{` and hands it as `open`. */
const parseSetOrObject = (p, open) => {
  if (p.at('}')) { p.next(); return { kind: 'ObjectTerm', text: p.text(open), entries: [] }; }
  const [head, potentialComprehension, mark] = readFirst(p);
  if (p.at('|') && potentialComprehension) return parseSet(p, mark, head, true, open);
  if (p.at('}') || p.at(',')) return parseSet(p, mark, head, potentialComprehension, open);
  if (p.at(':')) return parseObject(p, head, potentialComprehension, open);
  p.reset(mark);
  const full = p.parseTerm();
  if (p.at('}') || p.at(',')) return parseSet(p, mark, full, false, open);
  if (p.at(':')) return parseObject(p, full, potentialComprehension, open);
  p.fail('non-terminated set');
};

/** The `term` table's `set()` entry: the empty set. The core spots the three tokens and consumes `set`; OPA
 *  wants `(` hard against `set` (`set ()` is a parse error), though a space inside the parens is fine. */
const parseEmptySet = (p, token) => {
  if (typeof token.end === 'number' && p.peek().start !== token.end) p.fail('unexpected ( token');
  p.expect('(');
  p.expect(')');
  return { kind: 'SetTerm', text: p.text(token), items: [] };
};

defineSyntax('term', '[', parseArray);
defineSyntax('term', '{', parseSetOrObject);
defineSyntax('term', 'set()', parseEmptySet);
defineNode('ArrayTerm', evaluateArray);
defineNode('ObjectTerm', evaluateObject);
defineNode('SetTerm', evaluateSet);
