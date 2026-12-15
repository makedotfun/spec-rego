// L089-jwt-hs: io.jwt.verify_hs256, .verify_hs384, .verify_hs512. Its row is in DESIGN.md "Leaves".
//
// Each builtin answers whether the token's signature is the HMAC, under the secret, of the token's first two
// sections exactly as written ("header.payload", UTF-8 bytes), with SHA-256, SHA-384 or SHA-512. That is all
// it checks: the header is never decoded, so its "alg" is not compared with the builtin's, and the payload is
// not looked at -- a token signed HS256 verifies under verify_hs256 whatever its header claims, and a token
// whose header and payload are not JSON at all verifies if the signature matches. The secret is the string's
// UTF-8 bytes, empty included. A signature of the wrong length, or simply the wrong bytes, is false.
//
// Two failures are eval_builtin_error, in OPA v1.23.0's words: a token that is not three dot-separated
// sections ("encoded JWT must have 3 sections, found <n>", an empty token finding 1), and a signature
// section that is not raw base64url -- Go's RawURLEncoding, so no "=" padding, CR and LF ignored, a final
// quantum of two or three characters standing for one or two bytes, and anything else refused as
// "illegal base64 data at input byte <n>", counting the section's UTF-8 bytes as written. The parent leaves
// L088-jwt-decode and L087-hmac have not landed, so the base64url reader is written here and the HMAC-SHA
// machinery lives beside this file in jwt-hs/hmac.js.

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { hmac, utf8 } from './jwt-hs/hmac.js';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const VALUES = new Map([...ALPHABET].map((ch, i) => [ch, i]));

// Go's RawURLEncoding.DecodeString over the section's UTF-8 bytes: the decoded bytes, or the byte index of
// Go's CorruptInputError. CR and LF are skipped (but counted in the index); "=" is an illegal byte here, as
// is any character outside the alphabet, and a lone final character (length 1 mod 4) is illegal at itself.
// Non-zero padding bits in a final short quantum are accepted, as Go's non-strict decoder accepts them.
function decodeSignature(name, text) {
  const chars = []; // [value, byte index] of each significant character
  let byte = 0;
  for (const ch of text) {
    const at = byte;
    byte += utf8(ch).length;
    if (ch === '\r' || ch === '\n') continue;
    if (!VALUES.has(ch)) {
      throw builtinError(name, `illegal base64 data at input byte ${at}`);
    }
    chars.push([VALUES.get(ch), at]);
  }
  if (chars.length % 4 === 1) {
    throw builtinError(name, `illegal base64 data at input byte ${chars[chars.length - 1][1]}`);
  }
  const bytes = [];
  for (let i = 0; i < chars.length; i += 4) {
    const q = chars.slice(i, i + 4).map(([v]) => v);
    bytes.push((q[0] << 2) | (q[1] >> 4));
    if (q.length > 2) bytes.push(((q[1] & 15) << 4) | (q[2] >> 2));
    if (q.length > 3) bytes.push(((q[2] & 3) << 6) | q[3]);
  }
  return new Uint8Array(bytes);
}

const verify = (algorithm) => ([token, secret], { name }) => {
  const text = operandOf(name, 1, token, 'string');
  const key = operandOf(name, 2, secret, 'string');
  const sections = text.split('.');
  if (sections.length !== 3) {
    throw builtinError(name, `encoded JWT must have 3 sections, found ${sections.length}`);
  }
  const signature = decodeSignature(name, sections[2]);
  const expected = hmac(algorithm, utf8(key), utf8(`${sections[0]}.${sections[1]}`));
  if (signature.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i += 1) diff |= signature[i] ^ expected[i];
  return diff === 0;
};

defineBuiltin('io.jwt.verify_hs256', { fn: verify('sha256') });
defineBuiltin('io.jwt.verify_hs384', { fn: verify('sha384') });
defineBuiltin('io.jwt.verify_hs512', { fn: verify('sha512') });
