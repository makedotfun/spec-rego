// L089-jwt-hs: io.jwt.verify_hs256, .verify_hs384, .verify_hs512. Its row is in DESIGN.md "Leaves".
//
// OPA's v1/topdown/tokens.go (builtinJWTVerifyHS*): split the compact JWS, compute
// HMAC-SHA256/384/512 of the UTF-8 bytes of "header.payload" under the secret, decode the
// signature from base64url (with its Go error wording) and compare the raw bytes.
// The HMAC comes from L087-hmac; the token split and base64url decoding from L088-jwt-decode.

import { builtinError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isString } from '../core/value.js';
import { hmac } from './hmac.js';
import { decodeBase64Url, splitJwt, utf8Bytes } from './jwt-decode.js';

function sameBytes(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
}

function verifyHs(name, algorithm) {
  defineBuiltin(name, {
    fn: ([jwt, secret]) => {
      if (!isString(jwt)) throw operandTypeError(name, 1, jwt, 'string');
      if (!isString(secret)) throw operandTypeError(name, 2, secret, 'string');
      const split = splitJwt(jwt);
      if (split.error !== undefined) throw builtinError(name, split.error);
      const token = split.token;
      const mac = hmac(algorithm, utf8Bytes(secret), utf8Bytes(`${token.header}.${token.payload}`));
      const sig = decodeBase64Url(token.signature);
      if (sig.error !== undefined) throw builtinError(name, sig.error);
      return sameBytes(mac, sig.bytes);
    },
  });
}

verifyHs('io.jwt.verify_hs256', 'sha256');
verifyHs('io.jwt.verify_hs384', 'sha384');
verifyHs('io.jwt.verify_hs512', 'sha512');
