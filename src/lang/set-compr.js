// L027-set-compr — Set comprehensions `{t | body}`.
//
// A set comprehension collects the term `t` for every env in which its body
// holds, into a set: each distinct value once, in no particular order. The
// body's bindings stay inside the comprehension (the `locals` stage renames
// its locals apart, src/lang/assign/locals.js), so the comprehension yields
// its set under the env it was given, unchanged. A body that holds for no
// env, or a term undefined under every env the body gives, collects nothing
// and the comprehension is the empty set.
//
// The parser (src/lang/collections/parse.js) reads the `{`, the term and the
// `|`, and hands the rest to this leaf: parse the body up to the closing
// `}` and return the SetCompr node. When what follows the `|` is no body but
// a list (`{a | b, c}`), the parser treats the `|` as the set-union operator
// instead, so a parse error here with a comma next falls back to that.

import { evalBody, evaluate } from '../core/eval.js';
import { defineNode, defineSyntax } from '../core/registry.js';
import { setOf } from '../core/value.js';

// Parse `{t | body}`: the `{` and the term `t` have been read and the `|`
// consumed. Read the body up to the closing `}` and return the SetCompr
// node; the text spans from the `{`.
function parseSetCompr(p, first, open) {
  const body = p.parseBody('}');
  return { kind: 'SetCompr', text: p.text(open), term: first, body };
}

// Evaluate a set comprehension: for every env the body gives, every value
// the term takes there is collected; the set is yielded under the env the
// comprehension was given, so nothing bound inside it leaks out.
function* evaluateSetCompr(node, env) {
  const values = [];
  for (const e of evalBody(node.body, env)) {
    for (const [value] of evaluate(node.term, e)) values.push(value);
  }
  yield [setOf(values), env];
}

defineSyntax('comprehension', 'set', parseSetCompr);
defineNode('SetCompr', evaluateSetCompr);
