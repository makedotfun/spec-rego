// L089-jwt-hs: io.jwt.verify_hs256, .verify_hs384, .verify_hs512.
// OPA's io.jwt.verify_hs* (topdown/tokens.go): validates a 3-part JWS token and verifies
// its HMAC-SHA256/384/512 signature in constant time against the given secret string.

import { parseJSON } from '../core/json.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isObject, isString } from '../core/value.js';
import { hmac } from './hmac.js';

const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const B64_MAP = new Int8Array(128).fill(-1);
for (let i = 0; i < B64_CHARS.length; i++) B64_MAP[B64_CHARS.charCodeAt(i)] = i;

function utf8Encode(str) {
  const out = [];
  for (let i = 0; i < str.length; i++) {
    let cp = str.charCodeAt(i);
    if (cp >= 0xd800 && cp <= 0xdbff && i + 1 < str.length) {
      const lo = str.charCodeAt(i + 1);
      if (lo >= 0xdc00 && lo <= 0xdfff) { cp = ((cp - 0xd800) << 10) + (lo - 0xdc00) + 0x10000; i++; }
    }
    if (cp < 0x80) out.push(cp);
    else if (cp < 0x800) out.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    else out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
  }
  return new Uint8Array(out);
}

function utf8Decode(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length;) {
    const b0 = bytes[i++];
    if (b0 < 0x80) out += String.fromCharCode(b0);
    else if ((b0 & 0xe0) === 0xc0 && i < bytes.length) out += String.fromCharCode(((b0 & 0x1f) << 6) | (bytes[i++] & 0x3f));
    else if ((b0 & 0xf0) === 0xe0 && i + 1 < bytes.length) out += String.fromCharCode(((b0 & 0x0f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f));
    else if ((b0 & 0xf8) === 0xf0 && i + 2 < bytes.length) out += String.fromCodePoint(((b0 & 0x07) << 18) | ((bytes[i++] & 0x3f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f));
    else out += '\ufffd';
  }
  return out;
}

function b64Val(name, str, idx, label) {
  const ch = str.charCodeAt(idx);
  const v = ch < 128 ? B64_MAP[ch] : -1;
  if (v === -1) throw builtinError(name, `JWT ${label} had invalid encoding: illegal base64 data at input byte ${idx}`);
  return v;
}

function decodeB64Url(name, str, label) {
  const out = [];
  for (let i = 0; i < str.length; i += 4) {
    const rem = str.length - i;
    if (rem === 1) throw builtinError(name, `JWT ${label} had invalid encoding: illegal base64 data at input byte ${i}`);
    const v0 = b64Val(name, str, i, label);
    const v1 = b64Val(name, str, i + 1, label);
    out.push((v0 << 2) | (v1 >> 4));
    if (rem >= 3) {
      const v2 = b64Val(name, str, i + 2, label);
      out.push(((v1 & 0x0f) << 4) | (v2 >> 2));
      if (rem >= 4) out.push(((v2 & 0x03) << 6) | b64Val(name, str, i + 3, label));
    }
  }
  return new Uint8Array(out);
}

function parsePartJson(name, bytes, label) {
  try {
    return parseJSON(utf8Decode(bytes));
  } catch (err) {
    throw builtinError(name, `JWT ${label} had invalid JSON: ${err.message}`);
  }
}

function constantTimeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

function makeVerifyHs(name, jwtAlg, hashAlg) {
  return ([rawToken, rawSecret]) => {
    const token = operandOf(name, 1, rawToken, 'string');
    const secret = operandOf(name, 2, rawSecret, 'string');
    if (!token.includes('.')) throw builtinError(name, 'encoded JWT had no period separators');
    const parts = token.split('.');
    if (parts.length === 5) throw builtinError(name, 'JWT is a JWE object, which is not supported');
    if (parts.length !== 3) throw builtinError(name, `encoded JWT must have 3 sections, found ${parts.length}`);
    const header = parsePartJson(name, decodeB64Url(name, parts[0], 'header'), 'header');
    if (isObject(header) && header.has('enc')) throw builtinError(name, 'JWT is a JWE object, which is not supported');
    parsePartJson(name, decodeB64Url(name, parts[1], 'payload'), 'payload');
    const sigBytes = decodeB64Url(name, parts[2], 'signature');
    if (!isObject(header) || !header.has('alg')) return false;
    const alg = header.get('alg');
    if (!isString(alg) || alg !== jwtAlg) return false;
    const expected = hmac(hashAlg, utf8Encode(secret), utf8Encode(`${parts[0]}.${parts[1]}`));
    return constantTimeEqual(sigBytes, expected);
  };
}

defineBuiltin('io.jwt.verify_hs256', { fn: makeVerifyHs('io.jwt.verify_hs256', 'HS256', 'sha256') });
defineBuiltin('io.jwt.verify_hs384', { fn: makeVerifyHs('io.jwt.verify_hs384', 'HS384', 'sha384') });
defineBuiltin('io.jwt.verify_hs512', { fn: makeVerifyHs('io.jwt.verify_hs512', 'HS512', 'sha512') });
