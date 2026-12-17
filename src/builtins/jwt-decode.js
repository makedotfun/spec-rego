// L088-jwt-decode: io.jwt.decode. Its row is in DESIGN.md "Leaves".
//
// OPA's v1/topdown/tokens.go (builtinJWTDecode, decodeJWT, decodeHeader, validateJWTHeader,
// extractJSONObject) with Go's encoding/base64.URLEncoding and encoding/json: a compact JWS has
// three dot-separated sections; the header and payload decode from base64url to JSON objects
// and the signature's raw bytes become lowercase hex. A header cty of "JWT" recurses on the
// quoted inner token. Errors carry the section prefix and Go's base64 and JSON wording.

import { decodeBase64, decodeUtf8, encodeUtf8, URL_ALPHABET } from './base64-hex/bytes.js';
import { builtinError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isObject, isString } from '../core/value.js';
import { unmarshal } from './json-unmarshal.js';

const HEX = '0123456789abcdef';
const B64_ERROR = 'illegal base64url string: ';

export function decodeBase64Url(text) {
  const input = encodeUtf8(text);
  let bytes = input;
  if (bytes[bytes.length - 1] !== 61) {
    const mod = bytes.length % 4;
    if (mod === 2) bytes = [...bytes, 61, 61];
    else if (mod === 3) bytes = [...bytes, 61];
    else if (mod !== 0) return { error: `${B64_ERROR}${text}` };
  }
  const r = decodeBase64(bytes, URL_ALPHABET);
  if (r.error !== undefined) return { error: `illegal base64 data at input byte ${r.error}` };
  return { bytes: r.bytes };
}

function hexOf(bytes) {
  let out = '';
  for (const b of bytes) out += HEX[b >> 4] + HEX[b & 15];
  return out;
}

function jsonRaw(text) {
  try {
    return { value: unmarshal('json.unmarshal', text) };
  } catch (err) {
    let message = err.message;
    const prefix = 'json.unmarshal: ';
    if (message.startsWith(prefix)) message = message.slice(prefix.length);
    return { error: `invalid JSON: ${message}` };
  }
}

function jsonObject(text) {
  const r = jsonRaw(text);
  if (r.error !== undefined) return r;
  if (!isObject(r.value)) return { error: 'decoded JSON type was not an Object' };
  return r;
}

function trimQuotes(text) {
  let a = 0;
  let b = text.length;
  while (a < b && (text[a] === '"' || text[a] === "'")) a += 1;
  while (b > a && (text[b - 1] === '"' || text[b - 1] === "'")) b -= 1;
  return text.slice(a, b);
}

export function splitJwt(encoded) {
  if (!encoded.includes('.')) return { error: 'encoded JWT had no period separators' };
  const parts = encoded.split('.');
  if (parts.length !== 3) return { error: `encoded JWT must have 3 sections, found ${parts.length}` };
  return { token: { header: parts[0], payload: parts[1], signature: parts[2] } };
}

export function utf8Bytes(text) {
  return encodeUtf8(text);
}

function decodeHeader(name, token) {
  const header = decodeBase64Url(token.header);
  if (header.error !== undefined) {
    throw builtinError(name, `JWT header had invalid encoding: ${header.error}`);
  }
  const obj = jsonObject(decodeUtf8(header.bytes));
  if (obj.error !== undefined) throw builtinError(name, `bad JWT header: ${obj.error}`);
  if (obj.value.get('enc') !== undefined) {
    throw builtinError(name, 'JWT is a JWE object, which is not supported');
  }
  return obj.value;
}

function decodeToken(name, encoded) {
  if (!isString(encoded)) throw operandTypeError(name, 1, encoded, 'string');
  const split = splitJwt(encoded);
  if (split.error !== undefined) throw builtinError(name, split.error);
  const token = split.token;
  const header = decodeHeader(name, token);
  const payload = decodeBase64Url(token.payload);
  if (payload.error !== undefined) {
    throw builtinError(name, `JWT payload had invalid encoding: ${payload.error}`);
  }
  let payloadText = decodeUtf8(payload.bytes);
  const cty = header.get('cty');
  if (isString(cty) && cty === 'JWT') {
    return decodeToken(name, trimQuotes(payloadText));
  }
  const body = jsonObject(payloadText);
  if (body.error !== undefined) throw builtinError(name, body.error);
  const sig = decodeBase64Url(token.signature);
  if (sig.error !== undefined) {
    throw builtinError(name, `JWT signature had invalid encoding: ${sig.error}`);
  }
  return arrayOf([header, body.value, hexOf(sig.bytes)]);
}

defineBuiltin('io.jwt.decode', {
  fn: ([value]) => decodeToken('io.jwt.decode', value),
});
