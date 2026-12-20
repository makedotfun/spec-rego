// L070-base64-hex: base64.encode, .decode, .is_valid, base64url.encode, .encode_no_pad, .decode, hex.encode,
// .decode (UTF-8 bytes in strings). Its row is in DESIGN.md "Leaves".
//
// OPA's eight are Go's encoding/base64 (StdEncoding, URLEncoding, RawURLEncoding) and encoding/hex over the
// string's UTF-8 bytes. Decoding follows Go's decodeQuantum exactly: carriage returns and newlines are skipped
// anywhere, padding only closes the final quantum (two data characters take "==", three take "="), data after
// padding is corrupt, and a padded encoding refuses a short final quantum. A refusal is Go's CorruptInputError,
// `illegal base64 data at input byte N`, N a byte offset into the UTF-8 bytes: the offending byte itself, the
// start of an incomplete final quantum, the input's length when a second "=" never comes, or the first byte
// after the padding. Neither encoding is Strict: spare bits in the last data character are ignored, so "Zh=="
// decodes as "f" and base64.is_valid("Zh==") holds. base64.is_valid is StdEncoding's verdict alone: unpadded
// or URL-alphabet text is invalid there, however well-formed. base64url.decode takes the text padded or not:
// with an "=" anywhere the padded reading (and its error) stands, without one the raw reading does.
//
// hex.encode writes lowercase. hex.decode reads pairs; the first non-hex byte is Go's InvalidByteError,
// `encoding/hex: invalid byte: U+0067 'g'` (the %#U form: the code point, and the quoted character when Go
// prints it), checked pair by pair and, for a trailing single character, before the odd-length refusal
// `encoding/hex: odd length hex string`.
//
// A decoded byte string becomes a string here as Go's JSON output reads it (DESIGN.md "Values": strings are
// well-formed): valid UTF-8 sequences keep their rune, every other byte reads as one U+FFFD (Go's DecodeRune
// refusal, one byte at a time), which is also how count and the other string builtins then see it.

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

const STD = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const PRINTABLE = /^[\p{L}\p{M}\p{N}\p{P}\p{S}]$/u;

/** The UTF-8 bytes of the well-formed string `s`. */
function utf8Bytes(s) {
  const bytes = [];
  for (const ch of s) {
    const cp = ch.codePointAt(0);
    if (cp < 0x80) bytes.push(cp);
    else if (cp < 0x800) bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    else bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
  }
  return bytes;
}

// Go's utf8 accept ranges: a first byte's row gives the second byte's range, the sequence's size and the
// first byte's mask; later bytes are plain continuations. Rows: C2-DF, E0, E1-EC, ED, EE-EF, F0, F1-F3, F4.
const ACCEPT = [
  [0xc2, 0xdf, 0x80, 0xbf, 2, 0x1f], [0xe0, 0xe0, 0xa0, 0xbf, 3, 0x0f], [0xe1, 0xec, 0x80, 0xbf, 3, 0x0f],
  [0xed, 0xed, 0x80, 0x9f, 3, 0x0f], [0xee, 0xef, 0x80, 0xbf, 3, 0x0f], [0xf0, 0xf0, 0x90, 0xbf, 4, 0x07],
  [0xf1, 0xf3, 0x80, 0xbf, 4, 0x07], [0xf4, 0xf4, 0x80, 0x8f, 4, 0x07],
];

/** The rune at `bytes[i]` by Go's utf8.DecodeRune: {cp, size}, an invalid byte reading as U+FFFD of size 1. */
function decodeRune(bytes, i) {
  const b0 = bytes[i];
  if (b0 < 0x80) return { cp: b0, size: 1 };
  const row = ACCEPT.find(([lo, hi]) => b0 >= lo && b0 <= hi);
  if (row === undefined) return { cp: 0xfffd, size: 1 };
  const [, , lo, hi, size, mask] = row;
  if (i + size > bytes.length || bytes[i + 1] < lo || bytes[i + 1] > hi) return { cp: 0xfffd, size: 1 };
  let cp = b0 & mask;
  for (let k = 1; k < size; k += 1) {
    if ((bytes[i + k] & 0xc0) !== 0x80) return { cp: 0xfffd, size: 1 };
    cp = (cp << 6) | (bytes[i + k] & 0x3f);
  }
  return { cp, size };
}

/** The string of `bytes` read as Go reads a byte string: valid UTF-8 kept, every other byte one U+FFFD. */
function stringOf(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length;) {
    const { cp, size } = decodeRune(bytes, i);
    out += String.fromCodePoint(cp);
    i += size;
  }
  return out;
}

/** `bytes` in base64 with `alphabet`, "=" padding to a whole quantum when `pad`. */
function encode64(bytes, alphabet, pad) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b = [bytes[i], bytes[i + 1] ?? 0, bytes[i + 2] ?? 0];
    const n = bytes.length - i;
    out += alphabet[b[0] >> 2] + alphabet[((b[0] & 3) << 4) | (b[1] >> 4)];
    if (n > 1) out += alphabet[((b[1] & 15) << 2) | (b[2] >> 6)];
    else if (pad) out += '=';
    if (n > 2) out += alphabet[b[2] & 63];
    else if (pad) out += '=';
  }
  return out;
}

/** Go's decodeQuantum over `src` from `si`: {si, bytes} of one quantum, {done} at a clean end, or {error: offset}. */
function decodeQuantum(src, si, map, padded) {
  const dbuf = [];
  const skipNewlines = () => {
    while (si < src.length && (src[si] === 10 || src[si] === 13)) si += 1;
  };
  for (let j = 0; j < 4; j += 1) {
    if (si === src.length) {
      if (j === 0) return { done: true, si, bytes: [] };
      if (padded || j === 1) return { error: si - j };
      break;
    }
    const input = src[si];
    si += 1;
    const out = map[input];
    if (out !== undefined) {
      dbuf[j] = out;
      continue;
    }
    if (input === 10 || input === 13) {
      j -= 1;
      continue;
    }
    if (!padded || input !== 61) return { error: si - 1 };
    if (j <= 1) return { error: si - 1 };
    if (j === 2) {
      skipNewlines();
      if (si === src.length) return { error: src.length };
      if (src[si] !== 61) return { error: si - 1 };
      si += 1;
    }
    skipNewlines();
    if (si < src.length) return { error: si };
    break;
  }
  const bytes = [(dbuf[0] << 2) | (dbuf[1] >> 4)];
  if (dbuf.length > 2) bytes.push(((dbuf[1] & 15) << 4) | (dbuf[2] >> 2));
  if (dbuf.length > 3) bytes.push(((dbuf[2] & 3) << 6) | dbuf[3]);
  return { si, bytes };
}

/** Go's DecodeString: {bytes} of `src` under `alphabet` (padded or raw), or {error: offset}. */
function decode64(src, alphabet, padded) {
  const map = {};
  for (let i = 0; i < 64; i += 1) map[alphabet.charCodeAt(i)] = i;
  const bytes = [];
  let si = 0;
  for (;;) {
    const quantum = decodeQuantum(src, si, map, padded);
    if (quantum.error !== undefined) return quantum;
    bytes.push(...quantum.bytes);
    si = quantum.si;
    if (quantum.done) return { bytes };
  }
}

/** The decoded bytes of the base64 `text`, or the builtin error of `name`. */
function decoded(name, text, alphabet, padded) {
  const result = decode64(utf8Bytes(text), alphabet, padded);
  if (result.error !== undefined) {
    throw builtinError(name, `illegal base64 data at input byte ${result.error}`);
  }
  return result.bytes;
}

function encodeWith(alphabet, pad) {
  return ([value], { name }) => encode64(utf8Bytes(operandOf(name, 1, value, 'string')), alphabet, pad);
}

function decodeWith(alphabet, padded) {
  return ([value], { name }) => stringOf(decoded(name, operandOf(name, 1, value, 'string'), alphabet, padded));
}

function isValid([value], { name }) {
  const text = operandOf(name, 1, value, 'string');
  return decode64(utf8Bytes(text), STD, true).error === undefined;
}

/** The bytes of the base64url `text`, padded or not, or null. */
export function base64UrlDecode(text) {
  const bytes = utf8Bytes(text);
  const result = decode64(bytes, URL, bytes.includes(61));
  return result.error === undefined ? Uint8Array.from(result.bytes) : null;
}

function urlDecode([value], { name }) {
  const text = operandOf(name, 1, value, 'string');
  const bytes = utf8Bytes(text);
  const result = decode64(bytes, URL, bytes.includes(61));
  if (result.error !== undefined) {
    throw builtinError(name, `illegal base64 data at input byte ${result.error}`);
  }
  return stringOf(result.bytes);
}

const HEX = '0123456789abcdef';

function hexEncode([value], { name }) {
  const bytes = utf8Bytes(operandOf(name, 1, value, 'string'));
  return bytes.map((b) => HEX[b >> 4] + HEX[b & 15]).join('');
}

/** Go's %#U of the byte `b` as a rune: `U+0067 'g'`, the quoted character only when Go prints it. */
function goU(b) {
  const head = `U+${b.toString(16).toUpperCase().padStart(4, '0')}`;
  const ch = String.fromCodePoint(b);
  if (b !== 0x20 && !PRINTABLE.test(ch)) return head;
  const shown = b === 0x27 ? "\\'" : b === 0x5c ? '\\\\' : ch;
  return `${head} '${shown}'`;
}

function hexDecode([value], { name }) {
  const src = utf8Bytes(operandOf(name, 1, value, 'string'));
  const nibble = (b) => {
    if (b >= 48 && b <= 57) return b - 48;
    if (b >= 97 && b <= 102) return b - 87;
    if (b >= 65 && b <= 70) return b - 55;
    return -1;
  };
  const bytes = [];
  for (let i = 0; i + 1 < src.length; i += 2) {
    const hi = nibble(src[i]);
    if (hi < 0) throw builtinError(name, `encoding/hex: invalid byte: ${goU(src[i])}`);
    const lo = nibble(src[i + 1]);
    if (lo < 0) throw builtinError(name, `encoding/hex: invalid byte: ${goU(src[i + 1])}`);
    bytes.push((hi << 4) | lo);
  }
  if (src.length % 2 === 1) {
    const last = src[src.length - 1];
    if (nibble(last) < 0) throw builtinError(name, `encoding/hex: invalid byte: ${goU(last)}`);
    throw builtinError(name, 'encoding/hex: odd length hex string');
  }
  return stringOf(bytes);
}

defineBuiltin('base64.encode', { fn: encodeWith(STD, true) });
defineBuiltin('base64.decode', { fn: decodeWith(STD, true) });
defineBuiltin('base64.is_valid', { fn: isValid });
defineBuiltin('base64url.encode', { fn: encodeWith(URL, true) });
defineBuiltin('base64url.encode_no_pad', { fn: encodeWith(URL, false) });
defineBuiltin('base64url.decode', { fn: urlDecode });
defineBuiltin('hex.encode', { fn: hexEncode });
defineBuiltin('hex.decode', { fn: hexDecode });
