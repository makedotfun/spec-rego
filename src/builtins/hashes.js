// L086-hashes: crypto.md5, crypto.sha1, crypto.sha256 in plain JavaScript. Its row is in DESIGN.md
// "Leaves". Each takes one string and answers its digest as lowercase hex: OPA hashes the string's UTF-8
// bytes (Go's []byte(s)) and prints the sum with %x. The three digests are written out by hand under
// hashes/ -- MD5 (RFC 1321), SHA-1 and SHA-256 (FIPS 180-4) -- because the host's own hashing is
// banned by the quality gate, and a hand-written one is the leaf.
//
// A Rego string is well-formed (DESIGN.md "Values"): a lone surrogate in JSON or Rego source has already
// read as U+FFFD before it can reach here, as Go's decoder reads it. utf8() still maps one to U+FFFD, so
// the bytes are Go's however the string was made. A non-string operand is the catalogue's type error,
// thrown by operandOf; whether it stops the query or leaves the call undefined is the evaluator's.

import { InternalError } from '../core/errors.js';
import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { md5 } from './hashes/md5.js';
import { sha1 } from './hashes/sha1.js';
import { sha256 } from './hashes/sha256.js';

/** The UTF-8 bytes of `text`, Go's []byte(text): a lone surrogate encodes as U+FFFD. */
function utf8(text) {
  const out = new Uint8Array(text.length * 3);
  let n = 0;
  for (let i = 0; i < text.length; i += 1) {
    let point = text.charCodeAt(i);
    if (point >= 0xd800 && point <= 0xdbff) {
      const next = i + 1 < text.length ? text.charCodeAt(i + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        point = 0x10000 + ((point - 0xd800) << 10) + (next - 0xdc00);
        i += 1;
      } else {
        point = 0xfffd;
      }
    } else if (point >= 0xdc00 && point <= 0xdfff) {
      point = 0xfffd;
    }
    if (point < 0x80) {
      out[n] = point;
      n += 1;
    } else if (point < 0x800) {
      out[n] = 0xc0 | (point >> 6);
      out[n + 1] = 0x80 | (point & 0x3f);
      n += 2;
    } else if (point < 0x10000) {
      out[n] = 0xe0 | (point >> 12);
      out[n + 1] = 0x80 | ((point >> 6) & 0x3f);
      out[n + 2] = 0x80 | (point & 0x3f);
      n += 3;
    } else {
      out[n] = 0xf0 | (point >> 18);
      out[n + 1] = 0x80 | ((point >> 12) & 0x3f);
      out[n + 2] = 0x80 | ((point >> 6) & 0x3f);
      out[n + 3] = 0x80 | (point & 0x3f);
      n += 4;
    }
  }
  return out.slice(0, n);
}

/** `bytes` as lowercase hex, two digits a byte: Go's %x of a digest. */
function hex(bytes) {
  const digits = '0123456789abcdef';
  let text = '';
  for (const byte of bytes) text += digits[byte >> 4] + digits[byte & 0x0f];
  return text;
}

/**
 * digest(algorithm, bytes): the digest (a Uint8Array) of `bytes` under md5, sha1 or sha256 -- `algorithm`
 * one of those three names, `bytes` a Uint8Array. Exported for L087-hmac, which hashes byte strings it
 * builds itself; an unknown algorithm is a wiring bug, not an answer of OPA's.
 */
export function digest(algorithm, bytes) {
  if (algorithm === 'md5') return md5(bytes);
  if (algorithm === 'sha1') return sha1(bytes);
  if (algorithm === 'sha256') return sha256(bytes);
  throw new InternalError(`no digest algorithm ${algorithm}`);
}

/** The builtin `name`: the hex digest of its one string operand under `algorithm`. */
const hash = (name, algorithm) => (args) => hex(digest(algorithm, utf8(operandOf(name, 1, args[0], 'string'))));

defineBuiltin('crypto.md5', { fn: hash('crypto.md5', 'md5') });
defineBuiltin('crypto.sha1', { fn: hash('crypto.sha1', 'sha1') });
defineBuiltin('crypto.sha256', { fn: hash('crypto.sha256', 'sha256') });
