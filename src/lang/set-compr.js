// L027-set-compr: Set comprehensions `{t | body}`. Its row is in DESIGN.md "Leaves".
//
// The body runs under the variables bound around the comprehension (a closure: its own locals are renamed apart by
// the locals stage, so shadowing is plain lookup), and every value the head term takes under an env the body holds
// under is an element of the set, equal values once, in OPA's order (core/value.js). The comprehension itself is
// one value under the env it was written in: nothing the body bound escapes.

import { evalBody, evaluate } from '../core/eval.js';
import { defineNode, defineSyntax } from '../core/registry.js';
import { setOf } from '../core/value.js';

/** `{term | body}`, its `{` the token `open` and the `|` already read. */
function parseSetCompr(p, term, open) {
  const body = p.parseBody('}');
  return { kind: 'SetCompr', text: p.text(open), term, body };
}

function* evalSetCompr(node, env) {
  const values = [];
  for (const bodyEnv of evalBody(node.body, env)) {
    for (const [value] of evaluate(node.term, bodyEnv)) values.push(value);
  }
  yield [setOf(values), env];
}

defineSyntax('comprehension', 'set', parseSetCompr);
defineNode('SetCompr', evalSetCompr);
