// L070-base64-hex: base64.encode, .decode, .is_valid, base64url.encode, .encode_no_pad,
// .decode, hex.encode, .decode (UTF-8 bytes in strings). Its row is in DESIGN.md "Leaves".
//
// OPA v1.23.0 over Go's encoding/base64 and encoding/hex. Encoding reads the string's UTF-8
// bytes (a lone surrogate encodes as U+FFFD, as Go's range does); decoding builds a string
// from the bytes with Go's UTF-8 reading, each invalid byte becoming U+FFFD. base64.decode is
// StdEncoding: padding required, only CR and LF ignored, failure is eval_builtin_error
// `illegal base64 data at input byte <n>`. base64.is_valid never throws: false for a
// non-string or an undecodable one. base64url.decode first restores omitted padding (RFC 7515
// appendix C), refusing a length of 1 mod 4 without padding as `illegal base64url string:
// <text>`, then URLEncoding. hex.decode failures are Go's `encoding/hex: invalid byte: U+00XX
// 'c'` and `encoding/hex: odd length hex string`. A non-string operand elsewhere is
// eval_type_error.

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { typeName } from '../core/value.js';

const STD = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const HEX = '0123456789abcdef';

function utf8Bytes(text) {
  const bytes = [];
  for (const ch of text) {
    let cp = ch.codePointAt(0);
    if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
    if (cp < 0x80) bytes.push(cp);
    else if (cp < 0x800) bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    else {
      bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    }
  }
  return bytes;
}

function utf8Text(bytes) {
  let out = '';
  let i = 0;
  while (i < bytes.length) {
    const b = bytes[i];
    let cp = -1;
    let size = 1;
    if (b < 0x80) cp = b;
    else if (b >= 0xc2 && b <= 0xdf && cont(bytes, i + 1)) {
      cp = ((b & 0x1f) << 6) | (bytes[i + 1] & 0x3f);
      size = 2;
    } else if (b >= 0xe0 && b <= 0xef && cont(bytes, i + 1) && cont(bytes, i + 2)) {
      cp = ((b & 0x0f) << 12) | ((bytes[i + 1] & 0x3f) << 6) | (bytes[i + 2] & 0x3f);
      size = 3;
      if (cp < 0x800 || (cp >= 0xd800 && cp <= 0xdfff)) cp = -1;
    } else if (b >= 0xf0 && b <= 0xf4 && cont(bytes, i + 1) && cont(bytes, i + 2) && cont(bytes, i + 3)) {
      cp = ((b & 0x07) << 18) | ((bytes[i + 1] & 0x3f) << 12)
        | ((bytes[i + 2] & 0x3f) << 6) | (bytes[i + 3] & 0x3f);
      size = 4;
      if (cp < 0x10000 || cp > 0x10ffff) cp = -1;
    }
    if (cp < 0) {
      out += '�';
      i += 1;
    } else {
      out += String.fromCodePoint(cp);
      i += size;
    }
  }
  return out;
}

const cont = (bytes, i) => i < bytes.length && bytes[i] >= 0x80 && bytes[i] <= 0xbf;

function encode64(bytes, alphabet, pad) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = bytes[i + 1];
    const c = bytes[i + 2];
    out += alphabet[a >> 2] + alphabet[((a & 3) << 4) | ((b || 0) >> 4)];
    if (b === undefined) out += pad ? '==' : '';
    else if (c === undefined) out += alphabet[((b & 15) << 2)] + (pad ? '=' : '');
    else out += alphabet[((b & 15) << 2) | (c >> 6)] + alphabet[c & 63];
  }
  return out;
}

// Go's StdEncoding/URLEncoding DecodeString: bytes, or the corrupt-input byte offset.
function decode64(text, alphabet) {
  const clean = [];
  const offsets = [];
  const raw = utf8Bytes(text);
  for (let i = 0; i < raw.length; i += 1) {
    if (raw[i] === 13 || raw[i] === 10) continue;
    clean.push(String.fromCharCode(raw[i]));
    offsets.push(i);
  }
  const s = clean.join('');
  const bad = (index) => ({ error: offsets[Math.min(index, offsets.length - 1)] ?? 0 });
  if (s.length % 4 === 1) return bad(s.length - 1);
  if (s.length % 4 !== 0) return bad(s.length - (s.length % 4));
  const bytes = [];
  for (let i = 0; i < s.length; i += 4) {
    const last = i + 4 === s.length;
    const vals = [];
    for (let j = 0; j < 4; j += 1) {
      const ch = s[i + j];
      if (ch === '=') {
        if (!last || j < 2) return bad(i + j);
        if (j === 2 && s[i + 3] !== '=') return bad(i + j);
        vals.push(0);
      } else {
        const v = alphabet.indexOf(ch);
        if (v < 0) return bad(i + j);
        if (j > 0 && s[i + j - 1] === '=') return bad(i + j - 1);
        vals.push(v);
      }
    }
    bytes.push((vals[0] << 2) | (vals[1] >> 4));
    if (s[i + 2] !== '=') bytes.push(((vals[1] & 15) << 4) | (vals[2] >> 2));
    if (s[i + 3] !== '=') bytes.push(((vals[2] & 3) << 6) | vals[3]);
  }
  return { bytes };
}

function decodeOrThrow(name, text, alphabet) {
  const result = decode64(text, alphabet);
  if (result.error !== undefined) {
    throw builtinError(name, `illegal base64 data at input byte ${result.error}`);
  }
  return result.bytes;
}

const stringArg = (name, v) => operandOf(name, 1, v, 'string');

defineBuiltin('base64.encode', {
  fn: ([v]) => encode64(utf8Bytes(stringArg('base64.encode', v)), STD, true),
});
defineBuiltin('base64.decode', {
  fn: ([v]) => utf8Text(decodeOrThrow('base64.decode', stringArg('base64.decode', v), STD)),
});
defineBuiltin('base64.is_valid', {
  fn: ([v]) => typeName(v) === 'string' && decode64(v, STD).error === undefined,
});
defineBuiltin('base64url.encode', {
  fn: ([v]) => encode64(utf8Bytes(stringArg('base64url.encode', v)), URL, true),
});
defineBuiltin('base64url.encode_no_pad', {
  fn: ([v]) => encode64(utf8Bytes(stringArg('base64url.encode_no_pad', v)), URL, false),
});
defineBuiltin('base64url.decode', {
  fn: ([v]) => {
    let s = stringArg('base64url.decode', v);
    if (!s.endsWith('=')) {
      if (s.length % 4 === 2) s += '==';
      else if (s.length % 4 === 3) s += '=';
      else if (s.length % 4 === 1) {
        throw builtinError('base64url.decode', `illegal base64url string: ${s}`);
      }
    }
    return utf8Text(decodeOrThrow('base64url.decode', s, URL));
  },
});
defineBuiltin('hex.encode', {
  fn: ([v]) => utf8Bytes(stringArg('hex.encode', v))
    .map((b) => HEX[b >> 4] + HEX[b & 15]).join(''),
});
defineBuiltin('hex.decode', {
  fn: ([v]) => {
    const raw = utf8Bytes(stringArg('hex.decode', v));
    const bytes = [];
    for (let i = 0; i + 1 < raw.length; i += 2) {
      const hi = HEX.indexOf(String.fromCharCode(raw[i]).toLowerCase());
      const lo = HEX.indexOf(String.fromCharCode(raw[i + 1]).toLowerCase());
      if (hi < 0) throw hexByteError(raw[i]);
      if (lo < 0) throw hexByteError(raw[i + 1]);
      bytes.push((hi << 4) | lo);
    }
    if (raw.length % 2 === 1) {
      throw builtinError('hex.decode', 'encoding/hex: odd length hex string');
    }
    return utf8Text(bytes);
  },
});

function hexByteError(byte) {
  const hex = byte.toString(16).toUpperCase().padStart(4, '0');
  const ch = String.fromCharCode(byte);
  const printable = byte === 32 || /[\p{L}\p{N}\p{P}\p{S}]/u.test(ch);
  return builtinError('hex.decode',
    `encoding/hex: invalid byte: U+${hex}${printable ? ` '${ch}'` : ''}`);
}

// base64UrlDecode(text): the bytes of the base64url `text`, padded or not, or null.
export function base64UrlDecode(text) {
  let s = text;
  if (!s.endsWith('=')) {
    if (s.length % 4 === 2) s += '==';
    else if (s.length % 4 === 3) s += '=';
    else if (s.length % 4 === 1) return null;
  }
  const result = decode64(s, URL);
  return result.error === undefined ? new Uint8Array(result.bytes) : null;
}
