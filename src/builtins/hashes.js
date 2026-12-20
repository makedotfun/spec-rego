// L086-hashes: crypto.md5, crypto.sha1, crypto.sha256 in plain JavaScript. Its row is in DESIGN.md "Leaves".
//
// OPA's topdown/crypto.go hashes the string's UTF-8 bytes and answers the lower-case hex of the digest. The
// algorithms are in hashes/digests.js; digest() also knows sha384 and sha512 for the HMAC and JWT leaves. The byte
// helpers live here, not in core, so this leaf lands on any head.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { md5, sha1, sha256, sha384, sha512 } from './hashes/digests.js';

const ALGORITHMS = { md5, sha1, sha256, sha384, sha512 };

/** The UTF-8 bytes of the string `s`, a lone surrogate as U+FFFD, as Go's encoder writes one. (The gate declares no
 *  host global, so no TextEncoder here: encodeURIComponent writes the same bytes as %XX escapes.) */
export function bytesOf(s) {
  const escaped = encodeURIComponent(s.replace(/\p{Surrogate}/gu, '\ufffd'));
  const out = [];
  for (let i = 0; i < escaped.length; i += 1) {
    if (escaped[i] === '%') {
      out.push(parseInt(escaped.slice(i + 1, i + 3), 16));
      i += 2;
    } else out.push(escaped.charCodeAt(i));
  }
  return Uint8Array.from(out);
}

/** The lower-case hex text of `bytes`. */
export const hexOf = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

/** The digest (a Uint8Array) of `bytes` under `algorithm`: md5, sha1, sha256, sha384 or sha512. */
export function digest(algorithm, bytes) {
  return ALGORITHMS[algorithm](bytes);
}

/** The block size in bytes of `algorithm`'s compression function (what HMAC pads its key to). */
export const blockSize = (algorithm) => (algorithm === 'sha384' || algorithm === 'sha512' ? 128 : 64);

for (const algorithm of ['md5', 'sha1', 'sha256']) {
  const name = `crypto.${algorithm}`;
  defineBuiltin(name, { fn: ([v]) => hexOf(digest(algorithm, bytesOf(operandOf(name, 1, v, 'string')))) });
}
