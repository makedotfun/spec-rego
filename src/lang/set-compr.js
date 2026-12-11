// L027-set-compr: Set comprehensions `{t | body}`. Its row is in DESIGN.md "Leaves".
//
// The collections leaf reads the first element and hands the `|` here; what follows is a body up to `}`.
// The value is the set of the head term's values over every env the body holds under, the outer env
// unchanged: bindings the body makes are the comprehension's own (the locals stage has already renamed
// its declared locals apart), and a head term undefined under one body env contributes no element.

import { evalBody, evaluate } from '../core/eval.js';
import { defineNode, defineSyntax } from '../core/registry.js';
import { setOf } from '../core/value.js';

function parseSetCompr(p, first, open) {
  const body = p.parseBody('}');
  return { kind: 'SetCompr', text: p.text(open), term: first, body };
}

function* evalSetCompr(node, env) {
  const items = [];
  for (const e of evalBody(node.body, env)) {
    for (const [value] of evaluate(node.term, e)) items.push(value);
  }
  yield [setOf(items), env];
}

defineSyntax('comprehension', 'set', parseSetCompr);
defineNode('SetCompr', evalSetCompr);
