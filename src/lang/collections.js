// L014-collections: array, object and set terms (DESIGN.md "Leaves"): `[…]`, `{k: v}`, `{a, b}`, `set()`, any value as
// a key, their elements evaluated. The syntax and the term order are in src/lang/collections/; this module registers
// both and gives each node kind its evaluator. A set term yields one set per evaluation of its elements, an object
// term one object per evaluation of its entries, and an array term one array per evaluation of its items, in order.

import { evaluate } from '../core/eval.js';
import { defineNode, defineSyntax } from '../core/registry.js';
import { arrayOf, objectOf, setOf } from '../core/value.js';
import { parseArray, parseBrace, parseSetCall } from './collections/parse-collections.js';

function* evalTerms(terms, env, index, acc) {
  if (index === terms.length) {
    yield [acc, env];
    return;
  }
  for (const [value, e] of evaluate(terms[index], env)) {
    yield* evalTerms(terms, e, index + 1, [...acc, value]);
  }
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

function* evalArray(term, env) {
  for (const [items, e] of evalTerms(term.items, env, 0, [])) yield [arrayOf(items), e];
}

function* evalSet(term, env) {
  for (const [items, e] of evalTerms(term.items, env, 0, [])) yield [setOf(items), e];
}

function* evalObject(term, env) {
  for (const [pairs, e] of evalEntries(term.entries, env, 0, [])) yield [objectOf(pairs), e];
}

defineSyntax('term', '[', parseArray);
defineSyntax('term', '{', parseBrace);
defineSyntax('term', 'set()', parseSetCall);
defineNode('ArrayTerm', evalArray);
defineNode('SetTerm', evalSet);
defineNode('ObjectTerm', evalObject);
