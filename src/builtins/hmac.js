// L087-hmac: crypto.hmac.md5, .sha1, .sha256, .sha512, crypto.hmac.equal. Its row is in DESIGN.md "Leaves".
//
// OPA's v1/topdown/crypto.go (hmacHelper, builtinCryptoHmac*, builtinCryptoHmacEqual): crypto.hmac.X
// hashes the UTF-8 bytes of message (operand 1) under key (operand 2) and writes lowercase hex;
// crypto.hmac.equal compares two strings' bytes for equality. ./hmac/hmac.js implements RFC 2104
// over L086-hashes' digests and local SHA-512/384. hmac(algorithm, key, message) returns the raw
// HMAC as a Uint8Array.

import { operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isString } from '../core/value.js';
import { equalBytes, hmac } from './hmac/hmac.js';

export { hmac };

function stringBytes(text) {
  const out = [];
  for (let i = 0; i < text.length; i += 1) {
    const cp = text.codePointAt(i);
    if (cp > 0xffff) i += 1;
    let c = cp;
    if (c >= 0xd800 && c <= 0xdfff) c = 0xfffd;
    if (c < 0x80) {
      out.push(c);
      continue;
    }
    const n = c < 0x800 ? 1 : c < 0x10000 ? 2 : 3;
    out.push([0, 0xc0, 0xe0, 0xf0][n] | (c >> (6 * n)));
    for (let k = n - 1; k >= 0; k -= 1) out.push(0x80 | ((c >> (6 * k)) & 63));
  }
  return Uint8Array.of(...out);
}

function hexOf(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function hmacBuiltin(name, algorithm) {
  defineBuiltin(name, {
    fn: ([message, key]) => {
      if (!isString(message)) throw operandTypeError(name, 1, message, 'string');
      if (!isString(key)) throw operandTypeError(name, 2, key, 'string');
      return hexOf(hmac(algorithm, stringBytes(key), stringBytes(message)));
    },
  });
}

hmacBuiltin('crypto.hmac.md5', 'md5');
hmacBuiltin('crypto.hmac.sha1', 'sha1');
hmacBuiltin('crypto.hmac.sha256', 'sha256');
hmacBuiltin('crypto.hmac.sha512', 'sha512');

defineBuiltin('crypto.hmac.equal', {
  fn: ([a, b]) => {
    const name = 'crypto.hmac.equal';
    if (!isString(a)) throw operandTypeError(name, 1, a, 'string');
    if (!isString(b)) throw operandTypeError(name, 2, b, 'string');
    return equalBytes(stringBytes(a), stringBytes(b));
  },
});
