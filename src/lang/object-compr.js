// L028-object-compr: Object comprehensions `{k: v | body}` (DESIGN.md "Leaves"). Under each env
// its body holds, the key and the value take their values; each key/value pair enters the object,
// a key met once more keeping the first value it took. The parse function runs after the parser
// core has taken the `|` of a brace term whose first two pieces are a key and a value.

import { CODES, notImplemented, regoError } from '../core/errors.js';
import { defineNode, defineSyntax } from '../core/registry.js';
import { equal, objectOf } from '../core/value.js';
import { evalBody, evaluate } from '../core/eval.js';

const LEAF = 'L028-object-compr';

/** The [value, env] pairs of an ObjectCompr term: the object of every key/value pair, a key met
 * twice with different values raising OPA's object key conflict. */
function* evalObjectCompr(node, env) {
  const pairs = [];
  for (const e of evalBody(node.body, env)) {
    for (const [k, e1] of evaluate(node.key, e)) {
      for (const [v] of evaluate(node.value, e1)) {
        for (const [k0, v0] of pairs) {
          if (equal(k, k0) && !equal(v, v0)) {
            throw regoError(CODES.evalConflict, 'object keys must be unique');
          }
        }
        pairs.push([k, v]);
      }
    }
  }
  yield [objectOf(pairs), env];
}

defineSyntax('comprehension', 'object', (p, pair, tok) => {
  const body = p.parseBody('}');
  return { kind: 'ObjectCompr', text: p.text(tok), key: pair[0], value: pair[1], body };
});
defineNode('ObjectCompr', evalObjectCompr);
