// L086-hashes: crypto.md5, crypto.sha1, crypto.sha256 in plain JavaScript. Its row is in DESIGN.md "Leaves".
//
// Each builtin takes one Rego string, encodes it as UTF-8 and returns the lowercase hex digest. A non-string operand
// is OPA's eval_type_error, built by core/operands.js; the evaluator decides whether it stops the query (strict) or
// leaves the call undefined. digest(algorithm, bytes) is the shared export the leaves below this one build on
// (L087-hmac): the raw digest bytes of `bytes` under md5, sha1 or sha256.

import { InternalError } from '../core/errors.js';
import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { md5 } from './hashes/md5.js';
import { sha1 } from './hashes/sha1.js';
import { sha256 } from './hashes/sha256.js';
import { hexOf, utf8Bytes } from './hashes/utf8.js';

// digest(algorithm, bytes): the digest (a Uint8Array) of `bytes` under md5, sha1 or sha256.
export function digest(algorithm, bytes) {
  if (algorithm === 'md5') return md5(bytes);
  if (algorithm === 'sha1') return sha1(bytes);
  if (algorithm === 'sha256') return sha256(bytes);
  throw new InternalError(`unknown digest algorithm ${algorithm}`);
}

function hashFn(name, algorithm) {
  return ([arg]) => hexOf(digest(algorithm, utf8Bytes(operandOf(name, 1, arg, 'string'))));
}

defineBuiltin('crypto.md5', { fn: hashFn('crypto.md5', 'md5') });
defineBuiltin('crypto.sha1', { fn: hashFn('crypto.sha1', 'sha1') });
defineBuiltin('crypto.sha256', { fn: hashFn('crypto.sha256', 'sha256') });
