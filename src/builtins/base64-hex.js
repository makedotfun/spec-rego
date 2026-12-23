// L070-base64-hex: base64.encode, .decode, .is_valid, base64url.encode, .encode_no_pad, .decode, hex.encode, .decode
// (UTF-8 bytes in strings). Its row is in DESIGN.md "Leaves".
//
// Go's encoding/base64 (StdEncoding and URLEncoding, neither strict, so non-zero trailing bits in a
// padded quantum stand) and encoding/hex, as OPA's topdown/encoding.go calls them. A string is its
// UTF-8 bytes; decoded bytes read back as a string the way Go ranges over one, each byte that starts
// no well-formed UTF-8 sequence becoming one U+FFFD. Decoding ignores \r and \n wherever they fall
// and refuses anything else out of place as `illegal base64 data at input byte N`, N the byte offset
// Go's decodeQuantum reports: the offending byte itself, the start of a truncated final quantum, the
// input's length when a second "=" is missing, or the first byte of garbage after padding.
// base64.is_valid answers false for a non-string too, never an error. base64url.decode first repairs
// missing padding by length (RFC 7515 appendix C, as OPA does): a length 1 mod 4 with no trailing
// "=" is `illegal base64url string: <the string>`, and a string already ending in "=" is taken as it
// stands. hex.encode writes lowercase; hex.decode takes either case, checks pairs left to right
// before the odd-length check on the last byte, and refuses as Go does:
// `encoding/hex: invalid byte: U+0067 'g'` or `encoding/hex: odd length hex string`.

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

const STD = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const REPLACEMENT = '�';

// The UTF-8 bytes of `s`; a lone surrogate (which no core value holds) writes as U+FFFD.
function utf8Bytes(s) {
  const out = [];
  for (const ch of s) {
    let cp = ch.codePointAt(0);
    if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
    if (cp < 0x80) out.push(cp);
    else if (cp < 0x800) out.push(0xc0 | (cp >> 6), 0x80 | (cp & 63));
    else if (cp < 0x10000) out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
    else out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
  }
  return out;
}

// Go's utf8 accept ranges: for a lead byte, the sequence length and the second byte's allowed span.
function sequenceShape(b) {
  if (b >= 0xc2 && b <= 0xdf) return [2, 0x80, 0xbf];
  if (b === 0xe0) return [3, 0xa0, 0xbf];
  if (b >= 0xe1 && b <= 0xec) return [3, 0x80, 0xbf];
  if (b === 0xed) return [3, 0x80, 0x9f];
  if (b >= 0xee && b <= 0xef) return [3, 0x80, 0xbf];
  if (b === 0xf0) return [4, 0x90, 0xbf];
  if (b >= 0xf1 && b <= 0xf3) return [4, 0x80, 0xbf];
  if (b === 0xf4) return [4, 0x80, 0x8f];
  return null;
}

// The string of UTF-8 `bytes`, an ill-formed byte read as one U+FFFD (Go's utf8.DecodeRune).
function textOfBytes(bytes) {
  let out = '';
  let i = 0;
  while (i < bytes.length) {
    const b = bytes[i];
    if (b < 0x80) {
      out += String.fromCodePoint(b);
      i += 1;
      continue;
    }
    const shape = sequenceShape(b);
    const ok = shape !== null && i + shape[0] <= bytes.length
      && bytes[i + 1] >= shape[1] && bytes[i + 1] <= shape[2]
      && bytes.slice(i + 2, i + shape[0]).every((t) => t >= 0x80 && t <= 0xbf);
    if (!ok) {
      out += REPLACEMENT;
      i += 1;
      continue;
    }
    let cp = b & (0xff >> (shape[0] + 1));
    for (let k = 1; k < shape[0]; k += 1) cp = (cp << 6) | (bytes[i + k] & 63);
    out += String.fromCodePoint(cp);
    i += shape[0];
  }
  return out;
}

function encodeBytes(bytes, alphabet, pad) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const chunk = bytes.slice(i, i + 3);
    const n = (chunk[0] << 16) | ((chunk[1] ?? 0) << 8) | (chunk[2] ?? 0);
    out += alphabet[n >> 18] + alphabet[(n >> 12) & 63];
    out += chunk.length > 1 ? alphabet[(n >> 6) & 63] : pad ? '=' : '';
    out += chunk.length > 2 ? alphabet[n & 63] : pad ? '=' : '';
  }
  return out;
}

const valuesOf = (alphabet) => {
  const table = new Array(256).fill(-1);
  [...alphabet].forEach((ch, i) => {
    table[ch.codePointAt(0)] = i;
  });
  return table;
};
const STD_VALUES = valuesOf(STD);
const URL_VALUES = valuesOf(URL);

const isNewline = (b) => b === 0x0a || b === 0x0d;

// The index past any \r and \n at `si` in `bytes`, which Go's decoder skips wherever they fall.
function skipNewlines(bytes, si) {
  let i = si;
  while (i < bytes.length && isNewline(bytes[i])) i += 1;
  return i;
}

// Go's base64 decode of `bytes` under `table` (padding required): {bytes} or {at}, the corrupt offset.
function decodeGo(bytes, table) {
  const out = [];
  let si = 0;
  for (;;) {
    const dbuf = [0, 0, 0, 0];
    let dlen = 4;
    let trailing = -1;
    let j = 0;
    while (j < 4) {
      if (si === bytes.length) {
        if (j === 0) return { bytes: out };
        return { at: si - j };
      }
      const input = bytes[si];
      si += 1;
      const value = table[input];
      if (value >= 0) {
        dbuf[j] = value;
        j += 1;
        continue;
      }
      if (isNewline(input)) continue;
      if (input !== 0x3d || j < 2) return { at: si - 1 };
      if (j === 2) {
        si = skipNewlines(bytes, si);
        if (si === bytes.length) return { at: bytes.length };
        if (bytes[si] !== 0x3d) return { at: si - 1 };
        si += 1;
      }
      si = skipNewlines(bytes, si);
      if (si < bytes.length) trailing = si;
      dlen = j;
      break;
    }
    const n = (dbuf[0] << 18) | (dbuf[1] << 12) | (dbuf[2] << 6) | dbuf[3];
    out.push(n >> 16);
    if (dlen > 2) out.push((n >> 8) & 0xff);
    if (dlen > 3) out.push(n & 0xff);
    if (trailing >= 0) return { at: trailing };
  }
}

function decodedOrThrow(name, text, table) {
  const out = decodeGo(utf8Bytes(text), table);
  if (out.at !== undefined) throw builtinError(name, `illegal base64 data at input byte ${out.at}`);
  return out.bytes;
}

// OPA's base64url padding repair, then Go's URLEncoding decode: {bytes} or {error} in OPA's words.
function decodeUrl(text) {
  let s = text;
  if (!s.endsWith('=')) {
    const rem = utf8Bytes(s).length % 4;
    if (rem === 1) return { error: `illegal base64url string: ${s}` };
    if (rem === 2) s += '==';
    if (rem === 3) s += '=';
  }
  const out = decodeGo(utf8Bytes(s), URL_VALUES);
  return out.at === undefined ? { bytes: out.bytes } : { error: `illegal base64 data at input byte ${out.at}` };
}

// base64UrlDecode(text): the bytes of the base64url `text`, padded or not, or null.
export function base64UrlDecode(text) {
  if (typeof text !== 'string') return null;
  const out = decodeUrl(text);
  return out.bytes === undefined ? null : Uint8Array.from(out.bytes);
}

const hexValue = (b) => (b >= 0x30 && b <= 0x39 ? b - 0x30
  : b >= 0x61 && b <= 0x66 ? b - 0x57
    : b >= 0x41 && b <= 0x46 ? b - 0x37 : -1);

// Go's %#U of a byte: `U+0067 'g'` when printable, the bare `U+000A` when not. The character stands
// raw between the quotes, unescaped: a quote reads `U+0027 '''` and a backslash `U+005C '\'`.
function byteName(b) {
  const head = `U+${b.toString(16).toUpperCase().padStart(4, '0')}`;
  const ch = String.fromCodePoint(b);
  if (b !== 0x20 && !/^[\p{L}\p{M}\p{N}\p{P}\p{S}]$/u.test(ch)) return head;
  return `${head} '${ch}'`;
}

// Go's hex.DecodeString of `text`'s bytes: {bytes} or {error} in Go's words.
function decodeHex(text) {
  const src = utf8Bytes(text);
  const out = [];
  let j = 1;
  for (; j < src.length; j += 2) {
    const a = hexValue(src[j - 1]);
    if (a < 0) return { error: `encoding/hex: invalid byte: ${byteName(src[j - 1])}` };
    const b = hexValue(src[j]);
    if (b < 0) return { error: `encoding/hex: invalid byte: ${byteName(src[j])}` };
    out.push((a << 4) | b);
  }
  if (src.length % 2 === 1) {
    if (hexValue(src[j - 1]) < 0) return { error: `encoding/hex: invalid byte: ${byteName(src[j - 1])}` };
    return { error: 'encoding/hex: odd length hex string' };
  }
  return { bytes: out };
}

const stringOperand = (name, v) => operandOf(name, 1, v, 'string');

defineBuiltin('base64.encode', {
  fn: ([v]) => encodeBytes(utf8Bytes(stringOperand('base64.encode', v)), STD, true),
});
defineBuiltin('base64.decode', {
  fn: ([v]) => textOfBytes(decodedOrThrow('base64.decode', stringOperand('base64.decode', v), STD_VALUES)),
});
defineBuiltin('base64.is_valid', {
  fn: ([v]) => typeof v === 'string' && decodeGo(utf8Bytes(v), STD_VALUES).at === undefined,
});
defineBuiltin('base64url.encode', {
  fn: ([v]) => encodeBytes(utf8Bytes(stringOperand('base64url.encode', v)), URL, true),
});
defineBuiltin('base64url.encode_no_pad', {
  fn: ([v]) => encodeBytes(utf8Bytes(stringOperand('base64url.encode_no_pad', v)), URL, false),
});
defineBuiltin('base64url.decode', {
  fn: ([v]) => {
    const out = decodeUrl(stringOperand('base64url.decode', v));
    if (out.error !== undefined) throw builtinError('base64url.decode', out.error);
    return textOfBytes(out.bytes);
  },
});
defineBuiltin('hex.encode', {
  fn: ([v]) => utf8Bytes(stringOperand('hex.encode', v)).map((b) => b.toString(16).padStart(2, '0')).join(''),
});
defineBuiltin('hex.decode', {
  fn: ([v]) => {
    const out = decodeHex(stringOperand('hex.decode', v));
    if (out.error !== undefined) throw builtinError('hex.decode', out.error);
    return textOfBytes(out.bytes);
  },
});
