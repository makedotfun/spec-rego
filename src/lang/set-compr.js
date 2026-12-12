// L027-set-compr: Set comprehensions `{t | body}` (DESIGN.md "Terms"). The body runs in the environment
// the comprehension stands in, its own variables local to it (the locals rewrite has renamed them); every
// answer of the body gives the elements the term takes under that answer, equal elements standing once
// with the first spelling kept. No answer is the empty set, never undefined.

import { evalBody, evaluate } from '../core/eval.js';
import { defineNode, defineSyntax } from '../core/registry.js';
import { setOf } from '../core/value.js';

// `{t | body}` with `t` read and the `|` already consumed: the body up to the closing brace.
function parseSetCompr(p, term, open) {
  const body = p.parseBody('}');
  return { kind: 'SetCompr', text: p.text(open), term, body };
}

function* evalSetCompr(node, env) {
  const items = [];
  for (const answer of evalBody(node.body, env)) {
    for (const [value] of evaluate(node.term, answer)) items.push(value);
  }
  yield [setOf(items), env];
}

defineSyntax('comprehension', 'set', parseSetCompr);
defineNode('SetCompr', evalSetCompr);
