// L086-hashes: crypto.md5, crypto.sha1, crypto.sha256 in plain JavaScript. Its row is in DESIGN.md "Leaves".
//
// OPA's three hash builtins (topdown/crypto.go) hash the string operand's UTF-8 bytes and answer the
// lowercase hex digest. A non-string operand is refused in OPA's words by operandOf. The algorithms are
// RFC 1321 MD5 and FIPS 180-1/180-4 SHA-1/SHA-256, written out in hashes/ because src/ may not use
// node or browser globals (no crypto module, no TextEncoder).

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { hexOf, utf8 } from './hashes/common.js';
import { md5 } from './hashes/md5.js';
import { sha1 } from './hashes/sha1.js';
import { sha256 } from './hashes/sha256.js';

const ALGORITHMS = new Map([['md5', md5], ['sha1', sha1], ['sha256', sha256]]);

// digest(algorithm, bytes): the digest (a Uint8Array) of `bytes` under md5, sha1 or sha256.
export function digest(algorithm, bytes) {
  return ALGORITHMS.get(algorithm)(bytes);
}

const hash = (name, algorithm) => ({
  fn: ([s]) => hexOf(digest(algorithm, utf8(operandOf(name, 1, s, 'string')))),
});

defineBuiltin('crypto.md5', hash('crypto.md5', 'md5'));
defineBuiltin('crypto.sha1', hash('crypto.sha1', 'sha1'));
defineBuiltin('crypto.sha256', hash('crypto.sha256', 'sha256'));
