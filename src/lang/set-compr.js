// L027-set-compr: Set comprehensions `{t | body}` (DESIGN.md "Leaves"). Like the array form, the
// term takes every value it has under each env its body holds; the values are the set's elements,
// a composite value included (`{[x | …]}` of pairs). The parse function runs after the parser
// core has taken the `|` of a brace term whose first piece is not an object entry.

import { notImplemented } from '../core/errors.js';
import { defineNode, defineSyntax } from '../core/registry.js';
import { setOf } from '../core/value.js';
import { evalBody, evaluate } from '../core/eval.js';

const LEAF = 'L027-set-compr';

/** The [value, env] pairs of a SetCompr term: the set of every term value under every body env. */
function* evalSetCompr(node, env) {
  const vals = [];
  for (const e of evalBody(node.body, env)) {
    for (const [v] of evaluate(node.term, e)) vals.push(v);
  }
  yield [setOf(vals), env];
}

defineSyntax('comprehension', 'set', (p, first, tok) => {
  const body = p.parseBody('}');
  return { kind: 'SetCompr', text: p.text(tok), term: first, body };
});
defineNode('SetCompr', evalSetCompr);
