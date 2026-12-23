// L086-hashes: crypto.md5, crypto.sha1, crypto.sha256 in plain JavaScript. Its row is in DESIGN.md "Leaves".
//
// OPA's three hash the string operand's bytes and answer the digest as lowercase hex: Go's crypto/md5,
// crypto/sha1 and crypto/sha256 over []byte(string), written with %x. A Rego string here is well-formed
// (DESIGN.md "Values": the JSON reader and the lexer both read a lone surrogate escape as U+FFFD, as Go's
// decoder does), so its bytes are its UTF-8 encoding, code point by code point, astral characters included.
// The encoder below still writes a lone surrogate as U+FFFD, the replacement Go would hold, should one ever
// reach it. The digests themselves are in hashes/md5.js, hashes/sha1.js and hashes/sha256.js, written from
// RFC 1321 and FIPS 180-4; hashes/blocks.js holds the padding all three share.
//
// A non-string operand is the catalogue's type error: rego_type_error when the compiler knows the type,
// eval_type_error (`crypto.md5: operand 1 must be string but got number`) at evaluation, and undefined
// without --strict-builtin-errors. operandOf writes that message; whether it is fatal is the evaluator's.

import { InternalError } from '../core/errors.js';
import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { md5Digest } from './hashes/md5.js';
import { sha1Digest } from './hashes/sha1.js';
import { sha256Digest } from './hashes/sha256.js';

const DIGESTS = { md5: md5Digest, sha1: sha1Digest, sha256: sha256Digest };

/**
 * digest(algorithm, bytes): the digest (a Uint8Array) of `bytes` (a Uint8Array) under `algorithm`, one of
 * 'md5', 'sha1' or 'sha256' — the export L087-hmac builds on. Any other algorithm is a wiring bug of this
 * program, never an answer of OPA's, so it throws InternalError.
 */
export function digest(algorithm, bytes) {
  const fn = DIGESTS[algorithm];
  if (fn === undefined) throw new InternalError(`no digest algorithm ${algorithm}`);
  return fn(bytes);
}

/** The UTF-8 bytes of `text`, a lone surrogate written as U+FFFD (no Go string holds one). */
function utf8Of(text) {
  // Three bytes a code unit is the most UTF-8 ever needs (an astral character: four bytes, two units).
  const bytes = new Uint8Array(text.length * 3);
  let n = 0;
  for (const ch of text) {
    let cp = ch.codePointAt(0);
    if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
    if (cp < 0x80) bytes[n++] = cp;
    else if (cp < 0x800) {
      bytes[n++] = 0xc0 | (cp >> 6);
      bytes[n++] = 0x80 | (cp & 0x3f);
    } else if (cp < 0x10000) {
      bytes[n++] = 0xe0 | (cp >> 12);
      bytes[n++] = 0x80 | ((cp >> 6) & 0x3f);
      bytes[n++] = 0x80 | (cp & 0x3f);
    } else {
      bytes[n++] = 0xf0 | (cp >> 18);
      bytes[n++] = 0x80 | ((cp >> 12) & 0x3f);
      bytes[n++] = 0x80 | ((cp >> 6) & 0x3f);
      bytes[n++] = 0x80 | (cp & 0x3f);
    }
  }
  return bytes.subarray(0, n);
}

/** `bytes` as lowercase hex, two digits a byte, as Go's %x writes a digest. */
function hexOf(bytes) {
  let out = '';
  for (const byte of bytes) out += byte.toString(16).padStart(2, '0');
  return out;
}

/** The builtin `crypto.<algorithm>`: the hex digest of its one string operand. */
function hashBuiltin(algorithm) {
  const name = `crypto.${algorithm}`;
  return (args) => hexOf(digest(algorithm, utf8Of(operandOf(name, 1, args[0], 'string'))));
}

defineBuiltin('crypto.md5', { fn: hashBuiltin('md5') });
defineBuiltin('crypto.sha1', { fn: hashBuiltin('sha1') });
defineBuiltin('crypto.sha256', { fn: hashBuiltin('sha256') });
