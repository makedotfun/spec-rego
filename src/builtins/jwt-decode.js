// L088-jwt-decode: io.jwt.decode.
// OPA's io.jwt.decode (topdown/tokens.go): validates and decodes a 3-part JWS (including nested
// JWTs with header cty === "JWT", rejecting JWE headers with "enc") into [header, payload, sigHex].

import { parseJSON } from '../core/json.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isObject, isString } from '../core/value.js';

const NAME = 'io.jwt.decode';
const B64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const B64_TABLE = new Int8Array(128).fill(-1);
for (let i = 0; i < B64_ALPHABET.length; i++) B64_TABLE[B64_ALPHABET.charCodeAt(i)] = i;

function codeVal(str, idx, label) {
  const ch = str.charCodeAt(idx);
  const val = ch < 128 ? B64_TABLE[ch] : -1;
  if (val === -1) throw builtinError(NAME, `JWT ${label} had invalid encoding: illegal base64 data at input byte ${idx}`);
  return val;
}

function decodeBase64Url(str, label) {
  const bytes = [];
  let i = 0;
  while (i < str.length) {
    const rem = str.length - i;
    if (rem === 1) throw builtinError(NAME, `JWT ${label} had invalid encoding: illegal base64 data at input byte ${i}`);
    const v0 = codeVal(str, i, label);
    const v1 = codeVal(str, i + 1, label);
    bytes.push((v0 << 2) | (v1 >> 4));
    if (rem >= 3) {
      const v2 = codeVal(str, i + 2, label);
      bytes.push(((v1 & 0x0f) << 4) | (v2 >> 2));
      if (rem >= 4) {
        const v3 = codeVal(str, i + 3, label);
        bytes.push(((v2 & 0x03) << 6) | v3);
      }
    }
    i += 4;
  }
  return new Uint8Array(bytes);
}

function bytesToUtf8(bytes) {
  let out = '';
  let i = 0;
  while (i < bytes.length) {
    const b0 = bytes[i++];
    if (b0 < 0x80) {
      out += String.fromCharCode(b0);
    } else if ((b0 & 0xe0) === 0xc0 && i < bytes.length) {
      out += String.fromCharCode(((b0 & 0x1f) << 6) | (bytes[i++] & 0x3f));
    } else if ((b0 & 0xf0) === 0xe0 && i + 1 < bytes.length) {
      out += String.fromCharCode(((b0 & 0x0f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f));
    } else if ((b0 & 0xf8) === 0xf0 && i + 2 < bytes.length) {
      const cp = ((b0 & 0x07) << 18) | ((bytes[i++] & 0x3f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f);
      out += String.fromCodePoint(cp);
    } else {
      out += '\ufffd';
    }
  }
  return out;
}

function toHex(bytes) {
  let hex = '';
  for (let i = 0; i < bytes.length; i++) hex += bytes[i].toString(16).padStart(2, '0');
  return hex;
}

function parseJsonPart(text, label) {
  try {
    return parseJSON(text);
  } catch (err) {
    throw builtinError(NAME, `JWT ${label} had invalid JSON: ${err.message}`);
  }
}

function decodeJwtToken(token) {
  if (!token.includes('.')) throw builtinError(NAME, 'encoded JWT had no period separators');
  const parts = token.split('.');
  if (parts.length === 5) throw builtinError(NAME, 'JWT is a JWE object, which is not supported');
  if (parts.length !== 3) throw builtinError(NAME, `encoded JWT must have 3 sections, found ${parts.length}`);
  const headerBytes = decodeBase64Url(parts[0], 'header');
  const payloadBytes = decodeBase64Url(parts[1], 'payload');
  const sigBytes = decodeBase64Url(parts[2], 'signature');
  const header = parseJsonPart(bytesToUtf8(headerBytes), 'header');
  if (isObject(header) && header.has('enc')) {
    throw builtinError(NAME, 'JWT is a JWE object, which is not supported');
  }
  const payloadText = bytesToUtf8(payloadBytes);
  if (isObject(header) && header.has('cty')) {
    const cty = header.get('cty');
    if (isString(cty) && cty.toUpperCase() === 'JWT') {
      const inner = payloadText.trimStart().startsWith('"') ? parseJsonPart(payloadText, 'payload') : payloadText;
      if (isString(inner)) return decodeJwtToken(inner);
    }
  }
  const payload = parseJsonPart(payloadText, 'payload');
  return arrayOf([header, payload, toHex(sigBytes)]);
}

function builtinJwtDecode([raw]) {
  const token = operandOf(NAME, 1, raw, 'string');
  return decodeJwtToken(token);
}

defineBuiltin('io.jwt.decode', { fn: builtinJwtDecode });
