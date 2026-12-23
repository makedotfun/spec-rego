// L087-hmac: crypto.hmac.md5, .sha1, .sha256, .sha512 and crypto.hmac.equal. Its row is in DESIGN.md "Leaves".
//
// OPA's topdown/crypto.go: each hmac builtin keys the hash with the second string, feeds it the first, and
// answers the MAC in lowercase hex; equal compares the two strings' bytes (Go's hmac.Equal, so a difference in
// length is false, never an error). The hashes are L086's `digest`, as `crypto` is banned; the construction is
// RFC 2104 over the hash's block size, 64 bytes but for sha512's 128.

import { keptBytes } from '../core/kept-bytes.js';
import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { digest } from './hashes.js';

const BLOCK = { md5: 64, sha1: 64, sha256: 64, sha512: 128 };

// The UTF-8 bytes of a string, as Go holds it: a lone surrogate, which no Go string can hold, reads as U+FFFD.
function utf8(text) {
  const bytes = [];
  for (const ch of text) {
    let cp = ch.codePointAt(0);
    if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
    if (cp < 0x80) bytes.push(cp);
    else if (cp < 0x800) bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    else {
      bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    }
  }
  return bytes;
}

// The bytes a string operand stands for: the bytes it was decoded from when it keeps them (core/kept-bytes.js),
// else its characters in UTF-8.
const bytesOf = (bctx, text) => keptBytes(bctx, text) ?? utf8(text);

/**
 * The HMAC (a Uint8Array) of the bytes `message` under the key bytes `key`, by `algorithm` ('md5', 'sha1',
 * 'sha256' or 'sha512'): a key longer than the block is hashed first, then padded with zeros to the block, and
 * the inner pad (0x36) and outer pad (0x5c) are XORed into it around the message.
 */
export function hmac(algorithm, key, message) {
  const block = BLOCK[algorithm];
  let padded = [...key];
  if (padded.length > block) padded = [...digest(algorithm, padded)];
  while (padded.length < block) padded.push(0);
  const inner = digest(algorithm, [...padded.map((b) => b ^ 0x36), ...message]);
  return Uint8Array.from(digest(algorithm, [...padded.map((b) => b ^ 0x5c), ...inner]));
}

const hexOf = (bytes) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');

for (const algorithm of Object.keys(BLOCK)) {
  const name = `crypto.hmac.${algorithm}`;
  defineBuiltin(name, {
    fn: ([message, key], bctx) => {
      const messageBytes = bytesOf(bctx, operandOf(name, 1, message, 'string'));
      const keyBytes = bytesOf(bctx, operandOf(name, 2, key, 'string'));
      return hexOf(hmac(algorithm, keyBytes, messageBytes));
    },
  });
}

defineBuiltin('crypto.hmac.equal', {
  fn: ([a, b], bctx) => {
    const name = 'crypto.hmac.equal';
    const left = bytesOf(bctx, operandOf(name, 1, a, 'string'));
    const right = bytesOf(bctx, operandOf(name, 2, b, 'string'));
    if (left.length !== right.length) return false;
    let diff = 0;
    for (let i = 0; i < left.length; i++) diff |= left[i] ^ right[i];
    return diff === 0;
  },
});
