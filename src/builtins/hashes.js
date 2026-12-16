// L086-hashes: crypto.md5, crypto.sha1, crypto.sha256 in plain JavaScript. Its row is in DESIGN.md "Leaves".
//
// OPA's three builtins (topdown/crypto.go: builtinCryptoMd5, builtinCryptoSha1, builtinCryptoSha256) each take
// one string, hash its bytes — a Go string is its UTF-8 encoding — and answer the digest as lower-case hex
// (fmt.Sprintf("%x", sum)). A non-string operand is the catalogue's eval_type_error. The hashes themselves are
// hashes/md5.js, hashes/sha1.js and hashes/sha256.js over a Uint8Array; this module owns the string side:
// UTF-8 encoding, hex, registration, and the exported digest() L087-hmac builds on.
//
// UTF-8 is written out by hand: the platform's text encoder is no ES builtin, so the quality gate's
// no-undef (ES builtins only) refuses it, and src/ uses it nowhere. A Rego string is well-formed (DESIGN.md "Values": the lexer and
// core/json.js both answer toWellFormed(), a lone surrogate escape reading as U+FFFD), so no lone surrogate
// reaches here from a program; were one handed in, it encodes as U+FFFD, as Go's range over a string and
// the platform encoder both read it — the same replacement the string would already have undergone on the way in.

import { InternalError } from '../core/errors.js';
import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { md5Digest } from './hashes/md5.js';
import { sha1Digest } from './hashes/sha1.js';
import { sha256Digest } from './hashes/sha256.js';

const DIGESTS = { md5: md5Digest, sha1: sha1Digest, sha256: sha256Digest };

/**
 * digest(algorithm, bytes): the digest (a Uint8Array) of `bytes` (a Uint8Array) under 'md5', 'sha1' or
 * 'sha256' — 16, 20 or 32 bytes. Any other algorithm is a wiring bug of the caller, never a Rego answer.
 */
export function digest(algorithm, bytes) {
  const fn = DIGESTS[algorithm];
  if (fn === undefined) throw new InternalError(`digest: unknown algorithm ${algorithm}`);
  return fn(bytes);
}

/** The UTF-8 bytes of a Rego string, a lone surrogate reading as U+FFFD. Exported for L087-hmac's keys. */
export function utf8Bytes(text) {
  const out = [];
  for (const ch of text) {
    let cp = ch.codePointAt(0);
    if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
    if (cp < 0x80) out.push(cp);
    else if (cp < 0x800) out.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    else {
      out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    }
  }
  return Uint8Array.from(out);
}

const HEX = '0123456789abcdef';

/** `bytes` as lower-case hex, Go's %x of a byte slice. */
function hexOf(bytes) {
  let out = '';
  for (const byte of bytes) out += HEX[byte >> 4] + HEX[byte & 0xf];
  return out;
}

const hashBuiltin = (name, algorithm) => ([value]) =>
  hexOf(digest(algorithm, utf8Bytes(operandOf(name, 1, value, 'string'))));

defineBuiltin('crypto.md5', { fn: hashBuiltin('crypto.md5', 'md5') });
defineBuiltin('crypto.sha1', { fn: hashBuiltin('crypto.sha1', 'sha1') });
defineBuiltin('crypto.sha256', { fn: hashBuiltin('crypto.sha256', 'sha256') });
