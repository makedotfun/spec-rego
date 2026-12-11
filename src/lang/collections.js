// L014-collections: Array, object and set terms: `[…]`, `{k: v}`, `{a, b}`, `set()`, any value as a key, their
// elements evaluated (DESIGN.md "The parser" and "Evaluation"). A `|` after the first element is handed to the
// comprehension table's entry for the shape being read, as the design has it. The core evaluates collection terms
// itself, so this leaf's evaluators also stand in front of the core's (core/eval.js intercept), the way L012-assign
// stands in front of the core's `:=`.

import { CODES, RegoError } from '../core/errors.js';
import { evaluate, intercept } from '../core/eval.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';
import { arrayOf, objectOf, setOf } from '../core/value.js';

// The comprehension a `|` after the first element starts: `first` is that element (for an object, the
// [key, value] pair) and `open` the token that opened the term.
function comprehension(p, kind, first, open) {
  const parse = syntaxOf('comprehension', kind);
  if (parse === undefined) p.fail('comprehensions are not supported here');
  return parse(p, first, open);
}

// `[…]`: the opening token is already consumed. Elements are terms separated by commas, a trailing comma
// allowed; `[]` is the empty array.
function parseArray(p, open) {
  if (p.accept(']')) return { kind: 'ArrayTerm', text: p.text(open), items: [] };
  const lead = p.accept(','); // OPA allows one leading comma: `[, 1]` is `[1]`
  const first = p.parseTerm(0);
  if (!lead && p.accept('|')) return comprehension(p, 'array', first, open);
  const items = [first];
  while (p.accept(',')) {
    if (p.accept(']')) return { kind: 'ArrayTerm', text: p.text(open), items };
    items.push(p.parseTerm(0));
  }
  p.expect(']');
  return { kind: 'ArrayTerm', text: p.text(open), items };
}

// `{…}`: `{}` is the empty object, `{k: v, …}` an object and `{a, b, …}` a set, told apart by the colon after
// the first element. A trailing comma is allowed in either.
function parseBrace(p, open) {
  if (p.accept('}')) return { kind: 'ObjectTerm', text: p.text(open), entries: [] };
  const lead = p.accept(','); // as in an array: `{, 1}` is `{1}`, `{, "a": 1}` an object
  const first = p.parseTerm(0);
  if (p.accept(':')) {
    const firstValue = p.parseTerm(0);
    if (!lead && p.accept('|')) return comprehension(p, 'object', [first, firstValue], open);
    const entries = [[first, firstValue]];
    while (p.accept(',')) {
      if (p.accept('}')) return { kind: 'ObjectTerm', text: p.text(open), entries };
      const key = p.parseTerm(0);
      p.expect(':');
      entries.push([key, p.parseTerm(0)]);
    }
    p.expect('}');
    return { kind: 'ObjectTerm', text: p.text(open), entries };
  }
  if (!lead && p.accept('|')) return comprehension(p, 'set', first, open);
  const items = [first];
  while (p.accept(',')) {
    if (p.accept('}')) return { kind: 'SetTerm', text: p.text(open), items };
    items.push(p.parseTerm(0));
  }
  p.expect('}');
  return { kind: 'SetTerm', text: p.text(open), items };
}

// `set()`, the empty set: the core spots the three tokens and hands over with `set` consumed.
function parseEmptySet(p) {
  if (!p.adjacent()) p.fail('unexpected token ")"'); // `set ()` is not the empty set in OPA
  p.expect('(');
  p.expect(')');
  return { kind: 'SetTerm', text: 'set()', items: [] };
}

// One element's values under `env`. A builtin error inside an element makes that element
// undefined, as in OPA, unless strict builtin errors are on; values already produced stand.
function* evalElement(term, env) {
  try {
    yield* evaluate(term, env);
  } catch (err) {
    const builtin = err instanceof RegoError
      && (err.code === CODES.evalType || err.code === CODES.evalBuiltin);
    if (!builtin) throw err;
    env.ctx.builtinErrors.push(err);
    if (env.ctx.strict) throw err;
  }
}

// The values of `terms` under `env`: one list per combination of element values, in term
// order, each with the env its elements bound. Elements are read left to right, except that
// an element with no value yet is put off behind the rest and read again once they have had
// their turn: OPA binds a variable wherever in the term it is bound, so `[i, input.a[i]]`
// and `{i: input.a[i]}` read the binding element first. An element that still has no value
// after a full round leaves the whole term undefined.
function* evalTerms(terms, env, pending = terms.map((_, i) => i), done = new Map(), deferred = 0) {
  if (pending.length === 0) {
    yield [terms.map((_, i) => done.get(i)), env];
    return;
  }
  const [index, ...rest] = pending;
  const values = [...evalElement(terms[index], env)];
  if (values.length === 0) {
    if (rest.length > 0 && deferred < pending.length) {
      yield* evalTerms(terms, env, [...rest, index], done, deferred + 1);
    }
    return;
  }
  for (const [value, e] of values) {
    done.set(index, value);
    yield* evalTerms(terms, e, rest, done, 0);
    done.delete(index);
  }
}

function* evalItems(items, env) {
  yield* evalTerms(items, env);
}

// The [key, value] pairs of `entries` under `env`: keys and values are elements like any
// other, read in entry order, a key before its value unless a later term binds its variable.
function* evalEntries(entries, env) {
  const terms = entries.flatMap(([key, value]) => [key, value]);
  for (const [values, e] of evalTerms(terms, env)) {
    const pairs = entries.map((_, i) => [values[2 * i], values[2 * i + 1]]);
    yield [pairs, e];
  }
}

function* evalArray(term, env) {
  for (const [values, e] of evalItems(term.items, env)) yield [arrayOf(values), e];
}

// Any value may be a key. Of two equal keys the later value stands (objectOf), as OPA has it: no conflict.
function* evalObject(term, env) {
  for (const [pairs, e] of evalEntries(term.entries, env)) yield [objectOf(pairs), e];
}

// Any value may be an element, a composite included; equal elements are one (setOf).
function* evalSet(term, env) {
  for (const [values, e] of evalItems(term.items, env)) yield [setOf(values), e];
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
