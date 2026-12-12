// L026-array-compr: Array comprehensions `[t | body]` (DESIGN.md "Terms"). The body runs in the
// environment the comprehension stands in, its own variables local to it (the locals rewrite has renamed
// them); every answer of the body gives the elements the term takes under that answer, in the order the
// answers come, duplicates kept. No answer is the empty array, never undefined.

import { evalBody, evaluate } from '../core/eval.js';
import { defineNode, defineSyntax } from '../core/registry.js';
import { arrayOf } from '../core/value.js';

// `[t | body]` with `t` read and the `|` already consumed: the body up to the closing bracket.
function parseArrayCompr(p, term, open) {
  const body = p.parseBody(']');
  return { kind: 'ArrayCompr', text: p.text(open), term, body };
}

function* evalArrayCompr(node, env) {
  const items = [];
  for (const answer of evalBody(node.body, env)) {
    for (const [value] of evaluate(node.term, answer)) items.push(value);
  }
  yield [arrayOf(items), env];
}

defineSyntax('comprehension', 'array', parseArrayCompr);
defineNode('ArrayCompr', evalArrayCompr);
