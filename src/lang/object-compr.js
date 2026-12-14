// L028-object-compr: object comprehensions `{k: v | body}` and their key conflict
// (DESIGN.md "The AST", "Evaluation").
//
// The collections leaf reads the first key and value and hands over at the `|`; what
// follows is the comprehension's body, literals up to the closing brace, separated as
// any body's are. An empty body is no body at all, as OPA reads it: a parse error.
//
// Evaluating the term runs the body under the environment the term stands in, so a
// variable bound around the comprehension is captured and read inside it, while every
// binding the body and the head make stays inside: the term yields one object, under
// the environment it was given, however many answers the body has. For each answer the
// head's key and then its value are read; an answer under which either is undefined
// contributes no entry. Two entries whose keys are equal by value must agree on the
// value too, the first key's spelling standing; when they disagree the answer is
// OPA's eval_conflict_error, `object keys must be unique`, however the entries were
// reached. A body with no answer is the empty object, which is defined.

import { evalBody, evaluate } from '../core/eval.js';
import { defineNode, defineSyntax } from '../core/registry.js';
import { addUnique } from '../core/rule-values.js';
import { objectOf } from '../core/value.js';

// `{k: v | body}`, with `[k, v]` read and the `|` consumed, `open` the `{`.
function parseObjectCompr(p, first, open) {
  if (p.at('}')) p.fail('unexpected } token in object comprehension');
  const [key, value] = first;
  const body = p.parseBody('}');
  return { kind: 'ObjectCompr', text: p.text(open), key, value, body };
}

// The one object the comprehension builds, under the environment it was given.
function* evalObjectCompr(node, env) {
  const byKey = new Map();
  for (const answer of evalBody(node.body, env)) {
    for (const [key, keyEnv] of evaluate(node.key, answer)) {
      for (const [value] of evaluate(node.value, keyEnv)) {
        addUnique(byKey, key, value);
      }
    }
  }
  yield [objectOf(byKey.values()), env];
}

defineSyntax('comprehension', 'object', parseObjectCompr);
defineNode('ObjectCompr', evalObjectCompr);
