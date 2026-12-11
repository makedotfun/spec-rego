// L070-base64-hex: base64.encode, .decode, .is_valid, base64url.encode, .encode_no_pad, .decode, hex.encode,
// .decode (UTF-8 bytes in strings). Its row is in DESIGN.md "Leaves".
//
// OPA v1.23.0 (v1/topdown/encoding.go) is Go's encoding/base64 and encoding/hex over the string's bytes:
// StdEncoding for base64, URLEncoding for base64url.encode, RawURLEncoding for .encode_no_pad, and for
// base64url.decode the RFC 7515 padding correction (a missing pad is supplied; a length of 1 mod 4 with no
// trailing "=" is "illegal base64url string: <input>") before URLEncoding. Go's decoder ignores "\r" and "\n"
// anywhere, refuses misplaced padding and trailing garbage, and reports "illegal base64 data at input byte
// <offset>" with the offset in the input's bytes; the decoder below follows Go's decodeQuantum so the offsets
// agree. hex is lower-case, and its errors are Go's: "encoding/hex: odd length hex string" and
// "encoding/hex: invalid byte: %#U" of the offending byte. base64.is_valid answers false of a non-string too.
// A decoded byte string that is not valid UTF-8 reads back with U+FFFD per bad byte, as Go's JSON does.

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

const STD = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const HEX = '0123456789abcdef';

/** The UTF-8 bytes of a string; a lone surrogate encodes as U+FFFD, as Go ranges over a string. */
function utf8Bytes(text) {
  const bytes = [];
  for (let i = 0; i < text.length; i++) {
    let cp = text.codePointAt(i);
    if (cp > 0xffff) i++;
    if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
    if (cp < 0x80) bytes.push(cp);
    else if (cp < 0x800) bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    else bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
  }
  return bytes;
}

/** One UTF-8 sequence at bytes[i]: [code point, length], or null when no valid sequence starts there. */
function utf8At(bytes, i) {
  const b = bytes[i];
  const cont = (k) => i + k < bytes.length && (bytes[i + k] & 0xc0) === 0x80;
  const tail = (k) => bytes[i + k] & 0x3f;
  if (b >= 0xc2 && b <= 0xdf && cont(1)) return [((b & 0x1f) << 6) | tail(1), 2];
  if (b >= 0xe0 && b <= 0xef && cont(1) && cont(2)) {
    const cp = ((b & 0x0f) << 12) | (tail(1) << 6) | tail(2);
    if (cp >= 0x800 && !(cp >= 0xd800 && cp <= 0xdfff)) return [cp, 3];
  }
  if (b >= 0xf0 && b <= 0xf4 && cont(1) && cont(2) && cont(3)) {
    const cp = ((b & 0x07) << 18) | (tail(1) << 12) | (tail(2) << 6) | tail(3);
    if (cp >= 0x10000 && cp <= 0x10ffff) return [cp, 4];
  }
  return null;
}

/** Bytes read as a UTF-8 string, U+FFFD for each byte that starts no valid sequence. */
function utf8String(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length;) {
    if (bytes[i] < 0x80) {
      out += String.fromCharCode(bytes[i]);
      i++;
      continue;
    }
    const seq = utf8At(bytes, i);
    if (seq === null) {
      out += '\ufffd';
      i++;
    } else {
      out += String.fromCodePoint(seq[0]);
      i += seq[1];
    }
  }
  return out;
}

/** Bytes in the given base64 alphabet, with "=" padding unless pad is false. */
function encodeBase64(bytes, alphabet, pad) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const rest = bytes.length - i;
    const val = (bytes[i] << 16) | ((rest > 1 ? bytes[i + 1] : 0) << 8) | (rest > 2 ? bytes[i + 2] : 0);
    out += alphabet[(val >> 18) & 63] + alphabet[(val >> 12) & 63];
    out += rest > 1 ? alphabet[(val >> 6) & 63] : pad ? '=' : '';
    out += rest > 2 ? alphabet[val & 63] : pad ? '=' : '';
  }
  return out;
}

const decodeMap = (alphabet) => {
  const map = new Map();
  for (let i = 0; i < alphabet.length; i++) map.set(alphabet.charCodeAt(i), i);
  return map;
};
const STD_MAP = decodeMap(STD);
const URL_MAP = decodeMap(URL);

/**
 * Go's decodeQuantum over src (the input's bytes) from si: [next index, decoded bytes], or throws the corrupt
 * offset. Padding ends the input; anything but "\r"/"\n" after it is trailing garbage at its own offset.
 */
function decodeQuantum(src, si, map) {
  const dbuf = [0, 0, 0, 0];
  let dlen = 4;
  for (let j = 0; j < 4; j++) {
    if (si === src.length) {
      if (j === 0) return [si, []];
      throw si - j;
    }
    const input = src[si];
    si++;
    const out = map.get(input);
    if (out !== undefined) {
      dbuf[j] = out;
      continue;
    }
    if (input === 0x0a || input === 0x0d) {
      j--;
      continue;
    }
    if (input !== 0x3d) throw si - 1;
    if (j < 2) throw si - 1;
    if (j === 2) {
      while (si < src.length && (src[si] === 0x0a || src[si] === 0x0d)) si++;
      if (si === src.length) throw src.length;
      if (src[si] !== 0x3d) throw si - 1;
      si++;
    }
    while (si < src.length && (src[si] === 0x0a || src[si] === 0x0d)) si++;
    if (si < src.length) throw si;
    dlen = j;
    break;
  }
  const val = (dbuf[0] << 18) | (dbuf[1] << 12) | (dbuf[2] << 6) | dbuf[3];
  const bytes = [(val >> 16) & 0xff, (val >> 8) & 0xff, val & 0xff];
  return [si, bytes.slice(0, dlen - 1)];
}

/** Go's DecodeString: the decoded bytes, or throws the corrupt input byte offset. */
function decodeBase64(text, map) {
  const src = utf8Bytes(text);
  const bytes = [];
  let si = 0;
  while (si < src.length) {
    const [next, chunk] = decodeQuantum(src, si, map);
    si = next;
    bytes.push(...chunk);
    if (chunk.length < 3) break;
  }
  return bytes;
}

/** base64url text with OPA's padding correction, or null when its length is 1 mod 4 with no trailing "=". */
function paddedUrl(text) {
  if (text.endsWith('=')) return text;
  const rest = text.length % 4;
  if (rest === 0) return text;
  if (rest === 2) return `${text}==`;
  if (rest === 3) return `${text}=`;
  return null;
}

/** base64UrlDecode(text): the bytes of the base64url `text`, padded or not, or null. */
export function base64UrlDecode(text) {
  if (typeof text !== 'string') return null;
  const padded = paddedUrl(text);
  if (padded === null) return null;
  try {
    return new Uint8Array(decodeBase64(padded, URL_MAP));
  } catch {
    return null;
  }
}

const stringArg = (name, args) => operandOf(name, 1, args[0], 'string');

function decodeOrThrow(name, text, map) {
  try {
    return utf8String(decodeBase64(text, map));
  } catch (offset) {
    throw builtinError(name, `illegal base64 data at input byte ${offset}`);
  }
}

defineBuiltin('base64.encode', { fn: (args) => encodeBase64(utf8Bytes(stringArg('base64.encode', args)), STD, true) });
defineBuiltin('base64.decode', { fn: (args) => decodeOrThrow('base64.decode', stringArg('base64.decode', args), STD_MAP) });
defineBuiltin('base64.is_valid', {
  fn: (args) => {
    if (typeof args[0] !== 'string') return false;
    try {
      decodeBase64(args[0], STD_MAP);
      return true;
    } catch {
      return false;
    }
  },
});
defineBuiltin('base64url.encode', {
  fn: (args) => encodeBase64(utf8Bytes(stringArg('base64url.encode', args)), URL, true),
});
defineBuiltin('base64url.encode_no_pad', {
  fn: (args) => encodeBase64(utf8Bytes(stringArg('base64url.encode_no_pad', args)), URL, false),
});
defineBuiltin('base64url.decode', {
  fn: (args) => {
    const text = stringArg('base64url.decode', args);
    const padded = paddedUrl(text);
    if (padded === null) throw builtinError('base64url.decode', `illegal base64url string: ${text}`);
    return decodeOrThrow('base64url.decode', padded, URL_MAP);
  },
});

defineBuiltin('hex.encode', {
  fn: (args) => utf8Bytes(stringArg('hex.encode', args)).map((b) => HEX[b >> 4] + HEX[b & 15]).join(''),
});

/** Go's %#U of a byte, as in "encoding/hex: invalid byte: U+007A 'z'". */
function byteName(b) {
  const hex = b.toString(16).toUpperCase().padStart(4, '0');
  const printable = (b >= 0x20 && b < 0x7f) || (b >= 0xa1 && b !== 0xad);
  if (!printable) return `U+${hex}`;
  const ch = String.fromCharCode(b).replace('\\', '\\\\').replace("'", "\\'");
  return `U+${hex} '${ch}'`;
}

defineBuiltin('hex.decode', {
  fn: (args) => {
    const src = utf8Bytes(stringArg('hex.decode', args));
    const bytes = [];
    const value = (b) => HEX.indexOf(String.fromCharCode(b).toLowerCase());
    for (let i = 0; i + 1 < src.length; i += 2) {
      const hi = value(src[i]);
      const lo = value(src[i + 1]);
      if (hi < 0) throw builtinError('hex.decode', `encoding/hex: invalid byte: ${byteName(src[i])}`);
      if (lo < 0) throw builtinError('hex.decode', `encoding/hex: invalid byte: ${byteName(src[i + 1])}`);
      bytes.push((hi << 4) | lo);
    }
    if (src.length % 2 === 1) throw builtinError('hex.decode', 'encoding/hex: odd length hex string');
    return utf8String(bytes);
  },
});
