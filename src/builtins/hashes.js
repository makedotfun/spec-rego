// L086-hashes: crypto.md5, crypto.sha1, crypto.sha256 in plain JavaScript. Its row is in DESIGN.md "Leaves".
//
// OPA's v1/topdown/crypto.go (builtinCryptoMd5, builtinCryptoSha1, builtinCryptoSha256): the string's UTF-8
// bytes are hashed and written as lowercase hex. MD5 (RFC 1321), SHA-1 and SHA-256 (FIPS 180-4) are
// implemented in ./hashes/*.js. digest(algorithm, bytes) returns the raw digest as a Uint8Array.

import { operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isString } from '../core/value.js';
import { toBytes, toHex, utf8Bytes } from './hashes/bytes.js';
import { md5 } from './hashes/md5.js';
import { sha1 } from './hashes/sha1.js';
import { sha256 } from './hashes/sha256.js';

const DIGESTS = new Map([
  ['md5', md5],
  ['crypto.md5', md5],
  ['sha1', sha1],
  ['crypto.sha1', sha1],
  ['sha256', sha256],
  ['crypto.sha256', sha256],
]);

/** digest(algorithm, bytes): the digest (a Uint8Array) of `bytes` under md5, sha1 or sha256. */
export function digest(algorithm, bytes) {
  const fn = DIGESTS.get(algorithm);
  if (fn === undefined) throw new Error(`digest: unknown algorithm ${algorithm}`);
  return fn(toBytes(bytes));
}

function hashBuiltin(name, algorithm) {
  defineBuiltin(name, {
    fn: ([value]) => {
      if (!isString(value)) throw operandTypeError(name, 1, value, 'string');
      return toHex(digest(algorithm, utf8Bytes(value)));
    },
  });
}

hashBuiltin('crypto.md5', 'md5');
hashBuiltin('crypto.sha1', 'sha1');
hashBuiltin('crypto.sha256', 'sha256');
