// L014-collections: Array, object and set terms: `[…]`, `{k: v}`, `{a, b}`, `set()`, any value as a key, their
// elements evaluated (DESIGN.md "The parser", "The AST" and "Where OPA v1.23.0 decides").
//
// Parsing: the first element of a bracketed term (and an object term's first value) stops before a `|`, which
// hands the term to that comprehension's leaf; a `|` anywhere else inside the brackets is set union, as in
// `[1, {2} | {3}]`. The relations and `in`, which bind looser than `|`, still belong to that first element, so
// `[x == 1 | …]` and `{"a": x in xs}` read whole. Later elements are plain terms. A trailing comma is allowed.
//
// Evaluation: an array's elements run left to right. A set's elements and an object's entries run in term order
// (collections/term-order.js: scalars before variables and refs, refs by path), each key before its value, so of
// equal elements the one that sorts first stands and an object keeps the first key's spelling with the last value.
// Term-equal elements and keys are already one at parse time in OPA, so they are collapsed as they are read: a
// value a later duplicate overwrites is never evaluated, and no later stage sees it. An element that is
// undefined makes the whole term undefined; a ref with an unbound variable
// enumerates, binding it for the elements after it. The core evaluates collections itself, so this leaf's
// evaluators stand in front of it (core/eval.js intercept).
//
// Matching: an object or set term against a known value (a pattern of `=` or `:=`) matches entry by entry and
// element by element, backtracking over the value's entries and elements, so a variable in a key or an element
// binds to the key or element it matches (`{k: v} := {"a": 1}`, `{x, 2} = {1, 2}`). The core's matcher only
// evaluates an object term's keys and a set term whole, so it binds neither; this leaf's matchers stand in front
// of it likewise. Sizes must agree exactly, as OPA's unification of objects and sets requires.

import { evaluate, intercept, match } from '../core/eval.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';
import { INFIX } from '../core/syntax.js';
import { arrayOf, isObject, isSet, objectOf, setOf } from '../core/value.js';
import { orderedObjectEntries, orderedSetItems } from './collections/term-order.js';

const node = (p, tok, kind, fields) => ({ kind, text: p.text(tok), ...fields });

function comprehension(p, kind, first, tok) {
  const parse = syntaxOf('comprehension', kind);
  if (parse === undefined) p.fail('comprehensions are not supported here');
  return parse(p, first, tok);
}

function infixCall(p, start, op, left, right) {
  const name = INFIX[op].builtin;
  const fn = { kind: 'Ref', text: name, head: { kind: 'Var', name, text: name }, path: [] };
  return { kind: 'Call', text: p.text(start), fn, args: [left, right], target: null, infix: op };
}

// A bracketed term's first element: a term that may hold the operators looser than `|` (the relations and `in`)
// but stops before a `|` itself, so the caller can tell a comprehension from a union. `minLow` is the loosest
// such operator this element may still take, which keeps `a in b == c` and `a == b in c` grouped as elsewhere.
function parseFirst(p, minLow = 0) {
  const start = p.peek();
  let left = p.parseTerm(31);
  for (;;) {
    const tok = p.peek();
    const info = tok.type === 'punct' || tok.type === 'keyword' ? INFIX[tok.value] : undefined;
    if (info === undefined || info.power >= 30 || info.power < minLow) return left;
    p.next();
    left = infixCall(p, start, tok.value, left, parseFirst(p, info.power + 1));
  }
}

// The elements after the first, up to `close`: each a plain term, a trailing comma allowed.
function parseRest(p, close, items, read) {
  while (p.accept(',')) {
    if (p.at(close)) break;
    items.push(read());
  }
  p.expect(close);
  return items;
}

function parseArray(p, tok) {
  if (p.accept(']')) return node(p, tok, 'ArrayTerm', { items: [] });
  const first = parseFirst(p);
  if (p.accept('|')) return comprehension(p, 'array', first, tok);
  const items = parseRest(p, ']', [first], () => p.parseTerm(0));
  return node(p, tok, 'ArrayTerm', { items });
}

function parseObjectRest(p, tok, entries) {
  const read = () => {
    const key = p.parseTerm(0);
    p.expect(':');
    return [key, p.parseTerm(0)];
  };
  return node(p, tok, 'ObjectTerm', { entries: orderedObjectEntries(parseRest(p, '}', entries, read)) });
}

function parseBrace(p, tok) {
  if (p.accept('}')) return node(p, tok, 'ObjectTerm', { entries: [] });
  const first = parseFirst(p);
  if (p.accept(':')) {
    const value = parseFirst(p);
    if (p.accept('|')) return comprehension(p, 'object', [first, value], tok);
    return parseObjectRest(p, tok, [[first, value]]);
  }
  if (p.accept('|')) return comprehension(p, 'set', first, tok);
  const items = orderedSetItems(parseRest(p, '}', [first], () => p.parseTerm(0)));
  return node(p, tok, 'SetTerm', { items });
}

function parseEmptySet(p, tok) {
  p.expect('(');
  p.expect(')');
  return node(p, tok, 'SetTerm', { items: [] });
}

function* evalTerms(terms, env, index, acc) {
  if (index === terms.length) {
    yield [acc, env];
    return;
  }
  for (const [value, e] of evaluate(terms[index], env)) {
    yield* evalTerms(terms, e, index + 1, [...acc, value]);
  }
}

function* evalArray(term, env) {
  for (const [values, e] of evalTerms(term.items, env, 0, [])) yield [arrayOf(values), e];
}

function* evalSet(term, env) {
  for (const [values, e] of evalTerms(orderedSetItems(term.items), env, 0, [])) yield [setOf(values), e];
}

function* evalEntries(entries, env, index, acc) {
  if (index === entries.length) {
    yield [acc, env];
    return;
  }
  const [keyTerm, valueTerm] = entries[index];
  for (const [key, e1] of evaluate(keyTerm, env)) {
    for (const [value, e2] of evaluate(valueTerm, e1)) {
      yield* evalEntries(entries, e2, index + 1, [...acc, [key, value]]);
    }
  }
}

function* evalObject(term, env) {
  const entries = orderedObjectEntries(term.entries);
  for (const [pairs, e] of evalEntries(entries, env, 0, [])) yield [objectOf(pairs), e];
}

function* matchEntries(entries, pairs, index, used, env) {
  if (index === entries.length) {
    yield env;
    return;
  }
  const [keyTerm, valueTerm] = entries[index];
  for (let i = 0; i < pairs.length; i += 1) {
    if (used.has(i)) continue;
    for (const e1 of match(keyTerm, pairs[i][0], env)) {
      for (const e2 of match(valueTerm, pairs[i][1], e1)) {
        used.add(i);
        yield* matchEntries(entries, pairs, index + 1, used, e2);
        used.delete(i);
      }
    }
  }
}

function* matchObject(term, value, env) {
  if (!isObject(value)) return;
  const entries = orderedObjectEntries(term.entries);
  if (value.size !== entries.length) return;
  yield* matchEntries(entries, value.entries(), 0, new Set(), env);
}

function* matchItems(items, values, index, used, env) {
  if (index === items.length) {
    yield env;
    return;
  }
  for (let i = 0; i < values.length; i += 1) {
    if (used.has(i)) continue;
    for (const e of match(items[index], values[i], env)) {
      used.add(i);
      yield* matchItems(items, values, index + 1, used, e);
      used.delete(i);
    }
  }
}

function* matchSet(term, value, env) {
  if (!isSet(value)) return;
  const items = orderedSetItems(term.items);
  if (value.size !== items.length) return;
  yield* matchItems(items, value.values(), 0, new Set(), env);
}

defineSyntax('term', '[', parseArray);
defineSyntax('term', '{', parseBrace);
defineSyntax('term', 'set()', parseEmptySet);
defineNode('ArrayTerm', evalArray);
defineNode('ObjectTerm', evalObject);
defineNode('SetTerm', evalSet);
intercept('node', 'ArrayTerm', evalArray);
intercept('node', 'ObjectTerm', evalObject);
intercept('node', 'SetTerm', evalSet);
intercept('match', 'ObjectTerm', matchObject);
intercept('match', 'SetTerm', matchSet);
