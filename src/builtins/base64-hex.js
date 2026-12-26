// L070-base64-hex: base64.encode, .decode, .is_valid, base64url.encode, .encode_no_pad, .decode, hex.encode, .decode
// (UTF-8 bytes in strings; Go encoding/base64 and encoding/hex semantics and error messages).

import { operandOf, builtinError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

const STD = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** The UTF-8 bytes of a JS string (a lone surrogate becomes U+FFFD, as Go's JSON decoding leaves it). */
function utf8Encode(s) {
  const bytes = [];
  for (const ch of s) {
    let cp = ch.codePointAt(0);
    if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
    if (cp < 0x80) bytes.push(cp);
    else if (cp < 0x800) bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    else bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
  }
  return bytes;
}

/** Bytes as a Go string read back: valid UTF-8 sequences decode, each invalid byte becomes U+FFFD. */
function utf8Decode(bytes) {
  let out = '';
  let i = 0;
  while (i < bytes.length) {
    const b = bytes[i];
    let len = 0;
    let cp = 0;
    let min = 0;
    if (b < 0x80) { len = 1; cp = b; }
    else if (b >= 0xc2 && b <= 0xdf) { len = 2; cp = b & 0x1f; min = 0x80; }
    else if (b >= 0xe0 && b <= 0xef) { len = 3; cp = b & 0x0f; min = 0x800; }
    else if (b >= 0xf0 && b <= 0xf4) { len = 4; cp = b & 0x07; min = 0x10000; }
    let ok = len > 0 && i + len <= bytes.length;
    if (ok) {
      for (let j = 1; j < len; j++) {
        const c = bytes[i + j];
        if ((c & 0xc0) !== 0x80) { ok = false; break; }
        cp = (cp << 6) | (c & 0x3f);
      }
      if (cp < min || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) ok = false;
    }
    if (!ok) { out += '\ufffd'; i += 1; }
    else { out += String.fromCodePoint(cp); i += len; }
  }
  return out;
}

function b64Encode(bytes, alphabet, pad) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += alphabet[a >> 2] + alphabet[((a & 3) << 4) | (b >> 4)];
    out += i + 1 < bytes.length ? alphabet[((b & 15) << 2) | (c >> 6)] : (pad ? '=' : '');
    out += i + 2 < bytes.length ? alphabet[c & 63] : (pad ? '=' : '');
  }
  return out;
}

/**
 * Go encoding/base64 decodeQuantum, byte for byte: \r and \n are skipped, padding rules and
 * CorruptInputError offsets match Go's. Input is the string's UTF-8 bytes, so offsets are byte offsets.
 */
function b64Decode(text, alphabet, padded) {
  const src = utf8Encode(text);
  const bytes = [];
  let si = 0;
  while (true) {
    const dbuf = [0, 0, 0, 0];
    let dlen = 4;
    let err = null;
    let done = false;
    for (let j = 0; j < 4; j++) {
      if (si === src.length) {
        if (j === 0) return { bytes };
        if (j === 1 || padded) return { error: si - j };
        dlen = j; done = true; break;
      }
      const ch = String.fromCharCode(src[si]);
      si++;
      const v = alphabet.indexOf(ch);
      if (v !== -1) { dbuf[j] = v; continue; }
      if (ch === '\n' || ch === '\r') { j--; continue; }
      if (ch !== '=' || !padded) return { error: si - 1 };
      if (j < 2) return { error: si - 1 };
      if (j === 2) {
        while (si < src.length && (src[si] === 10 || src[si] === 13)) si++;
        if (si === src.length) return { error: src.length };
        if (src[si] !== 61) return { error: si - 1 };
        si++;
      }
      while (si < src.length && (src[si] === 10 || src[si] === 13)) si++;
      if (si < src.length) err = si;
      dlen = j; done = true; break;
    }
    const val = (dbuf[0] << 18) | (dbuf[1] << 12) | (dbuf[2] << 6) | dbuf[3];
    bytes.push((val >> 16) & 255);
    if (dlen > 2) bytes.push((val >> 8) & 255);
    if (dlen > 3) bytes.push(val & 255);
    if (err !== null) return { error: err };
    if (done && si >= src.length) return { bytes };
  }
}

function decodeOrThrow(name, text, alphabet, padded) {
  const r = b64Decode(text, alphabet, padded);
  if (r.error !== undefined) throw builtinError(name, `illegal base64 data at input byte ${r.error}`);
  return r.bytes;
}

const str = (name, args) => operandOf(name, 1, args[0], 'string');

defineBuiltin('base64.encode', { fn: (args) => b64Encode(utf8Encode(str('base64.encode', args)), STD, true) });
defineBuiltin('base64.decode', {
  fn: (args) => utf8Decode(decodeOrThrow('base64.decode', str('base64.decode', args), STD, true)),
});
defineBuiltin('base64.is_valid', {
  fn: (args) => typeof args[0] === 'string' && b64Decode(args[0], STD, true).error === undefined,
});
defineBuiltin('base64url.encode', { fn: (args) => b64Encode(utf8Encode(str('base64url.encode', args)), URL, true) });
defineBuiltin('base64url.encode_no_pad', {
  fn: (args) => b64Encode(utf8Encode(str('base64url.encode_no_pad', args)), URL, false),
});
defineBuiltin('base64url.decode', {
  fn: (args) => {
    let s = str('base64url.decode', args);
    if (!s.endsWith('=')) {
      const rem = utf8Encode(s).length % 4;
      if (rem === 2) s += '==';
      else if (rem === 3) s += '=';
      else if (rem === 1) throw builtinError('base64url.decode', `illegal base64url string: ${s}`);
    }
    return utf8Decode(decodeOrThrow('base64url.decode', s, URL, true));
  },
});

defineBuiltin('hex.encode', {
  fn: (args) => utf8Encode(str('hex.encode', args)).map((b) => b.toString(16).padStart(2, '0')).join(''),
});
defineBuiltin('hex.decode', {
  fn: (args) => {
    const src = utf8Encode(str('hex.decode', args));
    const bytes = [];
    const val = (b) => (b >= 48 && b <= 57 ? b - 48 : b >= 97 && b <= 102 ? b - 87 : b >= 65 && b <= 70 ? b - 55 : -1);
    for (let i = 0; i + 1 < src.length; i += 2) {
      const a = val(src[i]);
      const b = val(src[i + 1]);
      if (a === -1 || b === -1) {
        const bad = a === -1 ? src[i] : src[i + 1];
        const shown = bad >= 0x20 && bad !== 0x7f ? ` '${String.fromCharCode(bad)}'` : '';
        throw builtinError('hex.decode', `encoding/hex: invalid byte: U+${bad.toString(16).toUpperCase().padStart(4, '0')}${shown}`);
      }
      bytes.push((a << 4) | b);
    }
    if (src.length % 2 === 1) throw builtinError('hex.decode', 'encoding/hex: odd length hex string');
    return utf8Decode(bytes);
  },
});

// base64UrlDecode(text): the bytes of the base64url `text`, padded or not, or null.
export function base64UrlDecode(text) {
  let s = text;
  if (!s.endsWith('=')) {
    const rem = utf8Encode(s).length % 4;
    if (rem === 2) s += '==';
    else if (rem === 3) s += '=';
    else if (rem === 1) return null;
  }
  const r = b64Decode(s, URL, true);
  return r.error === undefined ? r.bytes : null;
}
