// L089-jwt-hs: io.jwt.verify_hs256, .verify_hs384 and .verify_hs512, as OPA's topdown/tokens.go verifies a JWS:
// the token's three sections, the signature section base64url-decoded (through that builtin, its error embedded
// after 'JWT signature had invalid encoding: '), and the HMAC of 'header.payload' under the secret compared with
// it. The header and payload are not read: no alg check, no JSON. Token and secret are taken by their bytes, kept
// bytes included (core/kept-bytes.js), as Go takes []byte of its strings.

import { keptBytes } from '../core/kept-bytes.js';
import { decodedSection, sectionBytes, sections } from '../core/jwt-token.js';
import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { utf8Bytes } from './base64-hex/bytes.js';
import { hmac } from './hmac.js';

const bytesOf = (bctx, text) => keptBytes(bctx, text) ?? utf8Bytes(text);

function verify(algorithm, [jwt, secret], bctx) {
  const token = operandOf(bctx.name, 1, jwt, 'string');
  const key = operandOf(bctx.name, 2, secret, 'string');
  const [, , signature] = sections(bctx.name, token);
  decodedSection(bctx, signature, 'JWT signature had invalid encoding: ');
  const signed = bytesOf(bctx, token);
  const message = signed.slice(0, signed.lastIndexOf(0x2e));
  const expected = hmac(algorithm, bytesOf(bctx, key), message);
  const given = sectionBytes(signature);
  if (given.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < given.length; i++) diff |= given[i] ^ expected[i];
  return diff === 0;
}

for (const bits of [256, 384, 512]) {
  defineBuiltin(`io.jwt.verify_hs${bits}`, { fn: (args, bctx) => verify(`sha${bits}`, args, bctx) });
}
