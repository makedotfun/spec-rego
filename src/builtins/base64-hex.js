// L070-base64-hex: base64.encode, .decode, .is_valid, base64url.encode, .encode_no_pad, .decode,
// hex.encode, .decode (UTF-8 bytes in strings), and exported base64UrlDecode(text).

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

const STD_ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const URL_ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

function makeTable(alpha) {
  const t = new Int8Array(128).fill(-1);
  for (let i = 0; i < alpha.length; i++) t[alpha.charCodeAt(i)] = i;
  return t;
}

const STD_TABLE = makeTable(STD_ALPHA);
const URL_TABLE = makeTable(URL_ALPHA);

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

function isCont(b) { return (b & 0xc0) === 0x80; }

function decodeThreeByte(bytes, i, b0) {
  if (i + 2 >= bytes.length) return null;
  const b1 = bytes[i + 1], b2 = bytes[i + 2];
  if (!isCont(b1) || !isCont(b2)) return null;
  if (b0 === 0xe0 && b1 < 0xa0) return null;
  if (b0 === 0xed && b1 >= 0xa0) return null;
  return String.fromCharCode(((b0 & 0x0f) << 12) | ((b1 & 0x3f) << 6) | (b2 & 0x3f));
}

function decodeFourByte(bytes, i, b0) {
  if (i + 3 >= bytes.length) return null;
  const b1 = bytes[i + 1], b2 = bytes[i + 2], b3 = bytes[i + 3];
  if (!isCont(b1) || !isCont(b2) || !isCont(b3)) return null;
  if (b0 === 0xf0 && b1 < 0x90) return null;
  if (b0 === 0xf4 && b1 >= 0x90) return null;
  const cp = ((b0 & 0x07) << 18) | ((b1 & 0x3f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f);
  return String.fromCodePoint(cp);
}

// Go utf8.DecodeRune-compatible UTF-8 decoding (each maximal invalid prefix -> U+FFFD).
function utf8Decode(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length;) {
    const b0 = bytes[i];
    if (b0 < 0x80) { out += String.fromCharCode(b0); i += 1; continue; }
    if (b0 >= 0xc2 && b0 <= 0xdf && i + 1 < bytes.length && isCont(bytes[i + 1])) {
      out += String.fromCharCode(((b0 & 0x1f) << 6) | (bytes[i + 1] & 0x3f));
      i += 2;
      continue;
    }
    if (b0 >= 0xe0 && b0 <= 0xef) {
      const ch = decodeThreeByte(bytes, i, b0);
      if (ch !== null) { out += ch; i += 3; continue; }
    } else if (b0 >= 0xf0 && b0 <= 0xf4) {
      const ch = decodeFourByte(bytes, i, b0);
      if (ch !== null) { out += ch; i += 4; continue; }
    }
    out += '\ufffd';
    i += 1;
  }
  return out;
}

function encodeBase64(bytes, alpha, pad) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const has1 = i + 1 < bytes.length;
    const has2 = i + 2 < bytes.length;
    const b1 = has1 ? bytes[i + 1] : 0;
    const b2 = has2 ? bytes[i + 2] : 0;
    out += alpha[b0 >> 2];
    out += alpha[((b0 & 0x03) << 4) | (b1 >> 4)];
    out += has1 ? alpha[((b1 & 0x0f) << 2) | (b2 >> 6)] : (pad ? '=' : '');
    out += has2 ? alpha[b2 & 0x3f] : (pad ? '=' : '');
  }
  return out;
}

function stripNewlines(str) {
  return str.indexOf('\n') === -1 && str.indexOf('\r') === -1 ? str : str.replace(/[\r\n]/g, '');
}

function decodeBase64Raw(text, table, requirePad) {
  const s = stripNewlines(text);
  let pad = 0;
  if (s.endsWith('==')) pad = 2;
  else if (s.endsWith('=')) pad = 1;
  if (requirePad && s.length % 4 !== 0) return { bytes: null, errIdx: s.length };
  if (pad > 0 && s.length % 4 !== 0) return { bytes: null, errIdx: s.length - pad };
  const bodyLen = s.length - pad;
  if (bodyLen % 4 === 1) return { bytes: null, errIdx: bodyLen - 1 };
  const out = [];
  for (let i = 0; i < bodyLen; i += 4) {
    const rem = bodyLen - i;
    const c0 = s.charCodeAt(i), c1 = s.charCodeAt(i + 1);
    const v0 = c0 < 128 ? table[c0] : -1, v1 = c1 < 128 ? table[c1] : -1;
    if (v0 === -1) return { bytes: null, errIdx: i };
    if (v1 === -1) return { bytes: null, errIdx: i + 1 };
    out.push((v0 << 2) | (v1 >> 4));
    if (rem >= 3) {
      const c2 = s.charCodeAt(i + 2), v2 = c2 < 128 ? table[c2] : -1;
      if (v2 === -1) return { bytes: null, errIdx: i + 2 };
      out.push(((v1 & 0x0f) << 4) | (v2 >> 2));
      if (rem >= 4) {
        const c3 = s.charCodeAt(i + 3), v3 = c3 < 128 ? table[c3] : -1;
        if (v3 === -1) return { bytes: null, errIdx: i + 3 };
        out.push(((v2 & 0x03) << 6) | v3);
      }
    }
  }
  return { bytes: new Uint8Array(out), errIdx: -1 };
}

export function base64UrlDecode(text) {
  if (typeof text !== 'string') return null;
  return decodeBase64Raw(text, URL_TABLE, false).bytes;
}

function hexVal(code) {
  if (code >= 48 && code <= 57) return code - 48;
  if (code >= 65 && code <= 70) return code - 55;
  if (code >= 97 && code <= 102) return code - 87;
  return -1;
}

function formatInvalidHexByte(code) {
  const hex = code.toString(16).toUpperCase().padStart(4, '0');
  const ch = code >= 0x20 && code <= 0x7e ? ` '${String.fromCharCode(code)}'` : '';
  return `encoding/hex: invalid byte: U+${hex}${ch}`;
}

function decodeHex(name, str) {
  const bytes = utf8Encode(str);
  const out = new Uint8Array(Math.floor(bytes.length / 2));
  for (let i = 0; i + 1 < bytes.length; i += 2) {
    const hi = hexVal(bytes[i]);
    if (hi === -1) throw builtinError(name, formatInvalidHexByte(bytes[i]));
    const lo = hexVal(bytes[i + 1]);
    if (lo === -1) throw builtinError(name, formatInvalidHexByte(bytes[i + 1]));
    out[i >> 1] = (hi << 4) | lo;
  }
  if (bytes.length % 2 !== 0) {
    const last = bytes[bytes.length - 1];
    if (hexVal(last) === -1) throw builtinError(name, formatInvalidHexByte(last));
    throw builtinError(name, 'encoding/hex: odd length hex string');
  }
  return out;
}

function encodeHex(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, '0');
  return out;
}

defineBuiltin('base64.encode', {
  fn: ([raw]) => encodeBase64(utf8Encode(operandOf('base64.encode', 1, raw, 'string')), STD_ALPHA, true),
});

defineBuiltin('base64.decode', {
  fn: ([raw]) => {
    const s = operandOf('base64.decode', 1, raw, 'string');
    const { bytes, errIdx } = decodeBase64Raw(s, STD_TABLE, true);
    if (!bytes) throw builtinError('base64.decode', `illegal base64 data at input byte ${errIdx}`);
    return utf8Decode(bytes);
  },
});

defineBuiltin('base64.is_valid', {
  fn: ([raw]) => {
    const s = operandOf('base64.is_valid', 1, raw, 'string');
    return decodeBase64Raw(s, STD_TABLE, true).bytes !== null;
  },
});

defineBuiltin('base64url.encode', {
  fn: ([raw]) => encodeBase64(utf8Encode(operandOf('base64url.encode', 1, raw, 'string')), URL_ALPHA, true),
});

defineBuiltin('base64url.encode_no_pad', {
  fn: ([raw]) => encodeBase64(utf8Encode(operandOf('base64url.encode_no_pad', 1, raw, 'string')), URL_ALPHA, false),
});

defineBuiltin('base64url.decode', {
  fn: ([raw]) => {
    const s = operandOf('base64url.decode', 1, raw, 'string');
    const { bytes, errIdx } = decodeBase64Raw(s, URL_TABLE, false);
    if (!bytes) throw builtinError('base64url.decode', `illegal base64 data at input byte ${errIdx}`);
    return utf8Decode(bytes);
  },
});

defineBuiltin('hex.encode', {
  fn: ([raw]) => encodeHex(utf8Encode(operandOf('hex.encode', 1, raw, 'string'))),
});

defineBuiltin('hex.decode', {
  fn: ([raw]) => utf8Decode(decodeHex('hex.decode', operandOf('hex.decode', 1, raw, 'string'))),
});
