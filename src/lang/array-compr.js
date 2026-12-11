// L026-array-compr: Array comprehensions `[t | body]`. Its row is in DESIGN.md "Leaves".
//
// The body runs under the variables bound around the comprehension (a closure: its own locals are renamed apart by
// the locals stage, so shadowing is plain lookup), and for every env the body holds under, every value the head
// term takes there is appended, in the order the body produces them, duplicates kept. The comprehension itself is
// one value under the env it was written in: nothing the body bound escapes.

import { evalBody, evaluate } from '../core/eval.js';
import { defineNode, defineSyntax } from '../core/registry.js';
import { arrayOf } from '../core/value.js';

/** `[term | body]`, its `[` the token `open` and the `|` already read. */
function parseArrayCompr(p, term, open) {
  const body = p.parseBody(']');
  return { kind: 'ArrayCompr', text: p.text(open), term, body };
}

function* evalArrayCompr(node, env) {
  const values = [];
  for (const bodyEnv of evalBody(node.body, env)) {
    for (const [value] of evaluate(node.term, bodyEnv)) values.push(value);
  }
  yield [arrayOf(values), env];
}

defineSyntax('comprehension', 'array', parseArrayCompr);
defineNode('ArrayCompr', evalArrayCompr);
