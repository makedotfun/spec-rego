// L086-hashes: crypto.md5, crypto.sha1, crypto.sha256 in plain JavaScript. Its row is in DESIGN.md "Leaves".
//
// OPA's topdown/crypto.go: each hashes the UTF-8 bytes of a string and answers the digest in lowercase hex. The
// digests are computed here (hashes/), as `crypto` is banned; `digest(algorithm, bytes)` is the shared export
// (crypto.hmac builds on it), for 'md5', 'sha1', 'sha256' and 'sha512', bytes in and bytes out.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { md5, sha1 } from './hashes/md5-sha1.js';
import { sha256, sha512 } from './hashes/sha2.js';

const ALGORITHMS = { md5, sha1, sha256, sha512 };

/** The digest of `bytes` (an array of numbers 0-255) under `algorithm` ('md5', 'sha1', 'sha256', 'sha512'). */
export function digest(algorithm, bytes) {
  return ALGORITHMS[algorithm]([...bytes]);
}

// The UTF-8 bytes of a string: a code point below 0x80 is one byte; above, a lead byte (0xc0, 0xe0 or 0xf0 marking
// 2, 3 or 4 bytes) and 1 to 3 continuation bytes of 6 bits each, the last 6 bits last.
const LEADS = [0xc0, 0xe0, 0xf0];

function utf8(s) {
  const out = [];
  for (const ch of s) {
    let rest = ch.codePointAt(0);
    if (rest < 0x80) {
      out.push(rest);
      continue;
    }
    const tails = rest < 0x800 ? 1 : rest < 0x10000 ? 2 : 3;
    const bytes = [];
    for (let i = 0; i < tails; i++, rest >>= 6) bytes.unshift(0x80 | (rest & 63));
    out.push(LEADS[tails - 1] | rest, ...bytes);
  }
  return out;
}

const hex = (bytes) => bytes.map((b) => b.toString(16).padStart(2, '0')).join('');

for (const algorithm of ['md5', 'sha1', 'sha256']) {
  const name = `crypto.${algorithm}`;
  defineBuiltin(name, { fn: ([s]) => hex(digest(algorithm, utf8(operandOf(name, 1, s, 'string')))) });
}
