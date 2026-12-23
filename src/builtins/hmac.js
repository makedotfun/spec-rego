// L087-hmac: crypto.hmac.md5, .sha1, .sha256, .sha512 and crypto.hmac.equal (DESIGN.md
// "Leaves"). OPA v1.23.0's topdown/crypto.go: each HMAC builtin takes the message first
// and the key second, hashes the UTF-8 bytes of both under Go's crypto/hmac with the
// named hash, and answers the sum in lowercase hex; crypto.hmac.equal answers whether
// the two operand strings' bytes are equal (hmac.Equal). A wrong-typed operand is OPA's
// eval_type_error naming the string type and its position; whether it stops the query is
// the evaluator's strict switch. The sums themselves come from L086-hashes' digest.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { digest } from './hashes.js';

// Go's hash block sizes: 64 bytes for MD5, SHA-1 and SHA-256, 128 for SHA-512.
const BLOCK_SIZES = { md5: 64, sha1: 64, sha256: 64, sha512: 128 };

/**
 * The HMAC (a Uint8Array) of the bytes `message` under the bytes `key`, with the hash
 * `algorithm` ('md5', 'sha1', 'sha256' or 'sha512'), as Go's crypto/hmac computes it: a
 * key longer than the block is hashed first, then padded with zeros to the block and
 * XORed with the inner and outer pads around the two digests.
 */
export function hmac(algorithm, key, message) {
  const blockSize = BLOCK_SIZES[algorithm];
  const keyBytes = key.length > blockSize ? digest(algorithm, key) : [...key];
  const paddedKey = Array.from({ length: blockSize }, (_, i) => keyBytes[i] ?? 0);
  const inner = digest(algorithm, [...paddedKey.map((byte) => byte ^ 0x36), ...message]);
  return Uint8Array.from(digest(algorithm, [...paddedKey.map((byte) => byte ^ 0x5c), ...inner]));
}

// The UTF-8 bytes of a string, a lone surrogate written as U+FFFD (no Go string holds one).
function utf8Bytes(s) {
  const out = [];
  for (const ch of s) {
    let cp = ch.codePointAt(0);
    if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
    if (cp < 0x80) out.push(cp);
    else if (cp < 0x800) out.push(0xc0 | (cp >> 6), 0x80 | (cp & 63));
    else if (cp < 0x10000) out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
    else out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
  }
  return out;
}

const hexOf = (bytes) => [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');

function hmacBuiltin(name, algorithm) {
  return ([message, key]) => {
    const messageBytes = utf8Bytes(operandOf(name, 1, message, 'string'));
    const keyBytes = utf8Bytes(operandOf(name, 2, key, 'string'));
    return hexOf(hmac(algorithm, keyBytes, messageBytes));
  };
}

for (const algorithm of ['md5', 'sha1', 'sha256', 'sha512']) {
  const name = `crypto.hmac.${algorithm}`;
  defineBuiltin(name, { fn: hmacBuiltin(name, algorithm) });
}

defineBuiltin('crypto.hmac.equal', {
  fn: ([mac1, mac2]) => {
    const a = utf8Bytes(operandOf('crypto.hmac.equal', 1, mac1, 'string'));
    const b = utf8Bytes(operandOf('crypto.hmac.equal', 2, mac2, 'string'));
    return a.length === b.length && a.every((byte, i) => byte === b[i]);
  },
});
