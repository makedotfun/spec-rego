// L026-array-compr: Array comprehensions `[t | body]` (DESIGN.md "Leaves"). The collections leaf's parser hands
// a `|` after a first element to this leaf's syntax entry, the first element read and the `|` consumed; what
// follows is the comprehension's body, literals up to the closing `]`. A body that is no body but a list
// (`[a | b, c]`) fails here at its comma, and the collections parser reads the `|` as the operator after all.
// The value is the array of the head's values in the order the body yields them (evaluate.js); the safety of
// comprehension scopes is collect.js's, for this kind and the two that follow it.

import { defineNode, defineSyntax } from '../core/registry.js';
import { arrayOf } from '../core/value.js';
import { comprValues } from './array-compr/evaluate.js';
import './array-compr/collect.js';
import './array-compr/review.js';
import './array-compr/spelling.js';

function parseArrayCompr(p, term, open) {
  const body = p.parseBody(']');
  if (body.length === 0) p.fail('unexpected "]" token: expected comprehension body');
  return { kind: 'ArrayCompr', text: p.text(open), term, body };
}

function* evalArrayCompr(node, env) {
  const values = [];
  for (const [value] of comprValues(node, env)) values.push(value);
  yield [arrayOf(values), env];
}

defineSyntax('comprehension', 'array', parseArrayCompr);
defineNode('ArrayCompr', evalArrayCompr);
