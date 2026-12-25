// L089-jwt-hs: io.jwt.verify_hs256, .verify_hs384, .verify_hs512. Its row is in DESIGN.md "Leaves".
//
// Whether a token's signature is the HMAC of its first two sections, as they are written, under the secret. Neither
// section is decoded, so a token io.jwt.decode refuses may still verify; only the signature must be base64url.

import { builtinError, operandOf } from '../core/operands.js';
import { RegoError } from '../core/errors.js';
import { builtinOf, defineBuiltin } from '../core/registry.js';
import { base64UrlDecode } from './base64-hex.js';
import { hmac } from './hmac.js';

// encodeURIComponent writes each byte of the UTF-8 that is no plain character as %XX.
const utf8Of = (text) =>
  encodeURIComponent(text.replace(/\p{Cs}/gu, '\ufffd')).match(/%..|./g)?.map((c) => (c[1] ? parseInt(c.slice(1), 16) : c.charCodeAt(0))) ?? [];

const DECODER = 'base64url.decode';

// Why `text` is no base64url text, in base64url.decode's words.
function whyBad(text) {
  try {
    builtinOf(DECODER).fn([text], { name: DECODER });
    return '';
  } catch (e) {
    if (e instanceof RegoError) return e.message.slice(DECODER.length + 2);
    throw e;
  }
}

function verify(name, algorithm, token, secret) {
  if (!token.includes('.')) throw builtinError(name, 'encoded JWT had no period separators');
  const sections = token.split('.');
  if (sections.length !== 3) {
    throw builtinError(name, `encoded JWT must have 3 sections, found ${sections.length}`);
  }
  const [header, payload, signature] = sections;
  const given = base64UrlDecode(signature);
  if (given === null) throw builtinError(name, whyBad(signature));
  const made = hmac(algorithm, utf8Of(secret), utf8Of(`${header}.${payload}`));
  return given.length === made.length && made.every((byte, i) => byte === given[i]);
}

for (const bits of [256, 384, 512]) {
  defineBuiltin(`io.jwt.verify_hs${bits}`, {
    fn: ([token, secret], { name }) =>
      verify(name, `sha${bits}`, operandOf(name, 1, token, 'string'), operandOf(name, 2, secret, 'string')),
  });
}
