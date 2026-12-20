// L086-hashes: crypto.md5, crypto.sha1, crypto.sha256. Its row is in DESIGN.md "Leaves".
//
// OPA's three are Go's crypto/md5, crypto/sha1 and crypto/sha256 over the string's UTF-8 bytes, answered as
// the digest in lowercase hex. A string here is well-formed (DESIGN.md "Values": a lone surrogate read from
// JSON already became U+FFFD), so encoding it code point by code point gives exactly the bytes Go holds.
// The digest itself is plain JavaScript (hashes/md5.js, hashes/sha.js), since src/ takes no platform global.

import { InternalError } from '../core/errors.js';
import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { md5Digest } from './hashes/md5.js';
import { sha1Digest, sha256Digest } from './hashes/sha.js';

const DIGESTS = { md5: md5Digest, sha1: sha1Digest, sha256: sha256Digest };

/** The UTF-8 bytes of the well-formed string `s`. */
function utf8Of(s) {
  const bytes = [];
  for (const ch of s) {
    const cp = ch.codePointAt(0);
    if (cp < 0x80) bytes.push(cp);
    else if (cp < 0x800) bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 63));
    else if (cp < 0x10000) bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
    else {
      bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
    }
  }
  return Uint8Array.from(bytes);
}

/** `bytes` in lowercase hex, two digits a byte. */
function hexOf(bytes) {
  let out = '';
  for (const byte of bytes) out += byte.toString(16).padStart(2, '0');
  return out;
}

/** The digest (a Uint8Array) of `bytes` under `algorithm`: 'md5', 'sha1' or 'sha256'. */
export function digest(algorithm, bytes) {
  const fn = DIGESTS[algorithm];
  if (fn === undefined) throw new InternalError(`digest: unknown algorithm ${String(algorithm)}`);
  return fn(bytes);
}

/** The builtin `crypto.<algorithm>`: the hex digest of the string operand's UTF-8 bytes. */
function hashBuiltin(algorithm) {
  const name = `crypto.${algorithm}`;
  return (args) => hexOf(digest(algorithm, utf8Of(operandOf(name, 1, args[0], 'string'))));
}

defineBuiltin('crypto.md5', { fn: hashBuiltin('md5') });
defineBuiltin('crypto.sha1', { fn: hashBuiltin('sha1') });
defineBuiltin('crypto.sha256', { fn: hashBuiltin('sha256') });
