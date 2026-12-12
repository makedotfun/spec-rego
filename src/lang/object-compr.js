// L028-object-compr: Object comprehensions `{k: v | body}` and their key conflict (DESIGN.md "Terms").
// The body runs in the environment the comprehension stands in, its own variables local to it (the locals
// rewrite has renamed them); every answer of the body gives one key and value, the key term read before
// the value term under that answer. Two answers giving one key different values are OPA's conflict,
// `object keys must be unique`; the same key with the same value stands once.

import { CODES, regoError } from '../core/errors.js';
import { evalBody, evaluate } from '../core/eval.js';
import { defineNode, defineSyntax } from '../core/registry.js';
import { equal, keyOf, objectOf } from '../core/value.js';

// `{k: v | body}` with `k: v` read and the `|` already consumed: the body up to the closing brace.
function parseObjectCompr(p, [key, value], open) {
  const body = p.parseBody('}');
  return { kind: 'ObjectCompr', text: p.text(open), key, value, body };
}

function* evalObjectCompr(node, env) {
  const byKey = new Map();
  for (const answer of evalBody(node.body, env)) {
    for (const [key, keyed] of evaluate(node.key, answer)) {
      for (const [value] of evaluate(node.value, keyed)) {
        const at = keyOf(key);
        const held = byKey.get(at);
        if (held !== undefined && !equal(held[1], value)) {
          throw regoError(CODES.evalConflict, 'object keys must be unique');
        }
        if (held === undefined) byKey.set(at, [key, value]);
      }
    }
  }
  yield [objectOf(byKey.values()), env];
}

defineSyntax('comprehension', 'object', parseObjectCompr);
defineNode('ObjectCompr', evalObjectCompr);
