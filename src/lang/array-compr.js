// L026-array-compr: Array comprehensions `[t | body]` (DESIGN.md "Leaves"). The comprehension's
// term takes every value it has under each env its body holds, in body order, as one array; the
// term may bind the body's variables (a ref with a variable, a call), and the values are the
// term's, not the body's. The bracket term hook claims `[` only when a `|` follows the first
// term is handed to this leaf (DESIGN.md "Terms"); other uses fall back to collection parsing.

import { notImplemented } from '../core/errors.js';
import { defineNode, defineSyntax } from '../core/registry.js';
import { arrayOf } from '../core/value.js';
import { evalBody, evaluate } from '../core/eval.js';

const LEAF = 'L026-array-compr';

/** The [value, env] pairs of an ArrayCompr term: every term value under every body env. */
function* evalArrayCompr(node, env) {
  const vals = [];
  for (const e of evalBody(node.body, env)) {
    for (const [v] of evaluate(node.term, e)) vals.push(v);
  }
  yield [arrayOf(vals), env];
}


defineSyntax('comprehension', 'array', (p, first, tok) => {
  const body = p.parseBody(']');
  return { kind: 'ArrayCompr', text: p.text(tok), term: first, body };
});
defineNode('ArrayCompr', evalArrayCompr);
