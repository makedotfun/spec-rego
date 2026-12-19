// L086-hashes: crypto.md5, crypto.sha1, crypto.sha256 in plain JavaScript. Its row is in DESIGN.md "Leaves".
//
// OPA's three hash builtins (topdown/builtins.go: builtinCryptoMD5, builtinCryptoSHA1, builtinCryptoSHA256)
// hash the operand string's bytes and answer the digest as lowercase hex (Go's encoding/hex). The operand is
// declared string in the catalogue, so a non-string argument is refused by the type checker before evaluation;
// the operandOf check here is the same refusal at evaluation time for a value whose type only shows then (one
// read from input or data). No string operand fails: every string hashes.
//
// The bytes hashed are the string's UTF-8 encoding. A Rego string value holds no lone surrogate (core/json.js
// reads a lone-surrogate escape as U+FFFD, and the lexer does the same), but a surrogate pair is one code point
// above U+FFFF and encodes as four bytes; a lone surrogate, were one ever to arrive, encodes as U+FFFD, which
// is what Go's range over a string yields for an unpaired surrogate's bytes and what a UTF-8 encoder writes.
//
// digest(algorithm, bytes) is exported for L087-hmac: algorithm is 'md5', 'sha1' or 'sha256' and bytes a
// Uint8Array; the answer is the raw digest as a Uint8Array (16, 20 or 32 bytes).

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { md5 } from './hashes/md5.js';
import { sha1 } from './hashes/sha1.js';
import { sha256 } from './hashes/sha256.js';

const ALGORITHMS = { md5, sha1, sha256 };
const HEX = '0123456789abcdef';

// The UTF-8 encoding of `s`, code point by code point.
function utf8(s) {
  const bytes = [];
  for (const ch of s) {
    let cp = ch.codePointAt(0);
    if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
    if (cp < 0x80) {
      bytes.push(cp);
    } else if (cp < 0x800) {
      bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    } else if (cp < 0x10000) {
      bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    } else {
      bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    }
  }
  return Uint8Array.from(bytes);
}

function hex(bytes) {
  let out = '';
  for (const byte of bytes) out += HEX[byte >> 4] + HEX[byte & 0xf];
  return out;
}

// digest(algorithm, bytes): the digest (a Uint8Array) of `bytes` under md5, sha1 or sha256.
export function digest(algorithm, bytes) {
  const fn = ALGORITHMS[algorithm];
  if (fn === undefined) throw new Error(`unknown digest algorithm: ${algorithm}`);
  return fn(bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes));
}

function hashBuiltin(algorithm) {
  return ([value], { name }) => hex(digest(algorithm, utf8(operandOf(name, 1, value, 'string'))));
}

defineBuiltin('crypto.md5', { fn: hashBuiltin('md5') });
defineBuiltin('crypto.sha1', { fn: hashBuiltin('sha1') });
defineBuiltin('crypto.sha256', { fn: hashBuiltin('sha256') });
