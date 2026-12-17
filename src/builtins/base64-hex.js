// L070-base64-hex: base64.encode, .decode, .is_valid, base64url.encode, .encode_no_pad, .decode, hex.encode,
// .decode (UTF-8 bytes in strings). Its row is in DESIGN.md "Leaves".
//
// OPA's topdown/encoding.go over Go's encoding/base64 and encoding/hex: the standard alphabet padded for
// base64, the URL alphabet padded for base64url.encode and unpadded for .encode_no_pad, and base64url.decode
// accepting either form (the raw form first, then the padded, so a failure reports the padded form's offset).
// A string is its UTF-8 bytes; decoded bytes read back as a string the way Go ranges over one, each byte that
// is not part of a well-formed UTF-8 sequence becoming U+FFFD. Decoding follows Go's decoder exactly: CR and
// LF are ignored anywhere, padding only closes the final quantum (newlines may sit between the two '=' of a
// pair and after it), trailing bits are not checked, and a failure is CorruptInputError's offset in the input
// bytes. Hex is lower-case; its failures are Go's invalid-byte and odd-length errors.

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

const STD = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const HEX = '0123456789abcdef';

// The UTF-8 bytes of a string, a lone surrogate reading as U+FFFD.
function utf8Bytes(text) {
  const bytes = [];
  for (const ch of text) {
    let cp = ch.codePointAt(0);
    if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
    if (cp < 0x80) bytes.push(cp);
    else if (cp < 0x800) bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    else {
      bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    }
  }
  return bytes;
}

// The second byte's accepted range for a multi-byte lead, Go's utf8 acceptance table: null for a lead that
// starts no well-formed sequence (a continuation, the overlong 0xc0/0xc1, or 0xf5 and up).
function leadRange(lead) {
  if (lead >= 0xc2 && lead <= 0xdf) return [2, 0x80, 0xbf];
  if (lead === 0xe0) return [3, 0xa0, 0xbf];
  if (lead >= 0xe1 && lead <= 0xec) return [3, 0x80, 0xbf];
  if (lead === 0xed) return [3, 0x80, 0x9f];
  if (lead >= 0xee && lead <= 0xef) return [3, 0x80, 0xbf];
  if (lead === 0xf0) return [4, 0x90, 0xbf];
  if (lead >= 0xf1 && lead <= 0xf3) return [4, 0x80, 0xbf];
  if (lead === 0xf4) return [4, 0x80, 0x8f];
  return null;
}

// One rune of `bytes` at `i` as [codePoint, width]: a well-formed sequence, else U+FFFD of width 1.
function runeAt(bytes, i) {
  const lead = bytes[i];
  if (lead < 0x80) return [lead, 1];
  const range = leadRange(lead);
  if (range === null) return [0xfffd, 1];
  const [size, lo, hi] = range;
  if (i + size > bytes.length) return [0xfffd, 1];
  if (bytes[i + 1] < lo || bytes[i + 1] > hi) return [0xfffd, 1];
  for (let k = 2; k < size; k += 1) {
    if (bytes[i + k] < 0x80 || bytes[i + k] > 0xbf) return [0xfffd, 1];
  }
  let cp = lead & (0x7f >> size);
  for (let k = 1; k < size; k += 1) cp = (cp << 6) | (bytes[i + k] & 0x3f);
  return [cp, size];
}

// Bytes read as a string, Go's range over a string of those bytes.
function stringOf(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length;) {
    const [cp, width] = runeAt(bytes, i);
    out += String.fromCodePoint(cp);
    i += width;
  }
  return out;
}

// Bytes in the alphabet, padded to a multiple of four when `padded`.
function encodeBase64(bytes, alphabet, padded) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const rest = bytes.length - i;
    const val = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    out += alphabet[(val >> 18) & 63] + alphabet[(val >> 12) & 63];
    out += rest > 1 ? alphabet[(val >> 6) & 63] : padded ? '=' : '';
    out += rest > 2 ? alphabet[val & 63] : padded ? '=' : '';
  }
  return out;
}

const decodeMap = (alphabet) => {
  const map = new Map();
  for (let i = 0; i < alphabet.length; i += 1) map.set(alphabet.charCodeAt(i), i);
  return map;
};
const STD_MAP = decodeMap(STD);
const URL_MAP = decodeMap(URL);

const isNewline = (b) => b === 10 || b === 13;

// Go's decodeQuantum padding: `si` just past the first '=' of a quantum of `j` digits. Answers
// {si, error}: error the CorruptInputError offset, or null with si past the padding and any newlines.
function readPadding(bytes, si, j) {
  if (j < 2) return { si, error: si - 1 };
  if (j === 2) {
    while (si < bytes.length && isNewline(bytes[si])) si += 1;
    if (si === bytes.length) return { si, error: bytes.length };
    if (bytes[si] !== 61) return { si, error: si - 1 };
    si += 1;
  }
  while (si < bytes.length && isNewline(bytes[si])) si += 1;
  return { si, error: si < bytes.length ? si : null };
}

// One quantum at `si`: {si, bytes, done, error} — done when the input ends with this quantum.
function decodeQuantum(bytes, si, map, padded) {
  const dbuf = [0, 0, 0, 0];
  let j = 0;
  while (j < 4) {
    if (si === bytes.length) {
      if (j === 0) return { si, bytes: [], done: true, error: null };
      if (j === 1 || padded) return { si, bytes: [], done: true, error: si - j };
      return { si, bytes: quantumBytes(dbuf, j), done: true, error: null };
    }
    const input = bytes[si];
    si += 1;
    const value = map.get(input);
    if (value !== undefined) {
      dbuf[j] = value;
      j += 1;
    } else if (isNewline(input)) {
      continue;
    } else if (!padded || input !== 61) {
      return { si, bytes: [], done: true, error: si - 1 };
    } else {
      const pad = readPadding(bytes, si, j);
      if (pad.error !== null) return { si: pad.si, bytes: [], done: true, error: pad.error };
      return { si: pad.si, bytes: quantumBytes(dbuf, j), done: true, error: null };
    }
  }
  return { si, bytes: quantumBytes(dbuf, 4), done: false, error: null };
}

function quantumBytes(dbuf, dlen) {
  const val = (dbuf[0] << 18) | (dbuf[1] << 12) | (dbuf[2] << 6) | dbuf[3];
  return [val >> 16, (val >> 8) & 255, val & 255].slice(0, dlen - 1);
}

// The decoded bytes of `text`, or {error} with Go's CorruptInputError offset in its UTF-8 bytes.
function decodeBase64(text, map, padded) {
  const bytes = utf8Bytes(text);
  const out = [];
  let si = 0;
  for (;;) {
    const quantum = decodeQuantum(bytes, si, map, padded);
    if (quantum.error !== null) return { error: quantum.error };
    out.push(...quantum.bytes);
    si = quantum.si;
    if (quantum.done) return { bytes: out };
  }
}

// base64url's two forms, raw first: the bytes, or the padded form's error offset.
function decodeBase64Url(text) {
  const raw = decodeBase64(text, URL_MAP, false);
  return raw.error === undefined ? raw : decodeBase64(text, URL_MAP, true);
}

const corrupt = (name, offset) => builtinError(name, `illegal base64 data at input byte ${offset}`);

function decodedString(name, result) {
  if (result.error !== undefined) throw corrupt(name, result.error);
  return stringOf(result.bytes);
}

const stringArg = (name, args) => operandOf(name, 1, args[0], 'string');

const encoder = (name, alphabet, padded) => (args) =>
  encodeBase64(utf8Bytes(stringArg(name, args)), alphabet, padded);

defineBuiltin('base64.encode', { fn: encoder('base64.encode', STD, true) });
defineBuiltin('base64url.encode', { fn: encoder('base64url.encode', URL, true) });
defineBuiltin('base64url.encode_no_pad', { fn: encoder('base64url.encode_no_pad', URL, false) });

defineBuiltin('base64.decode', {
  fn: (args) => decodedString('base64.decode', decodeBase64(stringArg('base64.decode', args), STD_MAP, true)),
});
defineBuiltin('base64.is_valid', {
  fn: (args) => decodeBase64(stringArg('base64.is_valid', args), STD_MAP, true).error === undefined,
});
defineBuiltin('base64url.decode', {
  fn: (args) => decodedString('base64url.decode', decodeBase64Url(stringArg('base64url.decode', args))),
});

defineBuiltin('hex.encode', {
  fn: (args) => utf8Bytes(stringArg('hex.encode', args)).map((b) => HEX[b >> 4] + HEX[b & 15]).join(''),
});

// Go's %#U of a byte: U+00XX, with the character quoted when Go prints it (not a control, not U+00A0 or
// U+00AD; a quote and a backslash escaped).
function byteName(b) {
  const name = `U+${b.toString(16).toUpperCase().padStart(4, '0')}`;
  const printable = (b >= 0x20 && b <= 0x7e) || (b >= 0xa1 && b !== 0xad);
  if (!printable) return name;
  const ch = String.fromCodePoint(b);
  return `${name} '${ch === "'" || ch === '\\' ? `\\${ch}` : ch}'`;
}

const hexValue = (b) => {
  if (b >= 48 && b <= 57) return b - 48;
  if (b >= 97 && b <= 102) return b - 87;
  if (b >= 65 && b <= 70) return b - 55;
  return -1;
};

// Go's hex.DecodeString over the string's UTF-8 bytes: pairs in order, the last byte of an odd-length
// string checked before the odd length itself is reported.
function decodeHex(text) {
  const bytes = utf8Bytes(text);
  const out = [];
  const invalid = (b) => builtinError('hex.decode', `encoding/hex: invalid byte: ${byteName(b)}`);
  let i = 0;
  for (; i + 1 < bytes.length; i += 2) {
    const hi = hexValue(bytes[i]);
    if (hi < 0) throw invalid(bytes[i]);
    const lo = hexValue(bytes[i + 1]);
    if (lo < 0) throw invalid(bytes[i + 1]);
    out.push((hi << 4) | lo);
  }
  if (i < bytes.length) {
    if (hexValue(bytes[i]) < 0) throw invalid(bytes[i]);
    throw builtinError('hex.decode', 'encoding/hex: odd length hex string');
  }
  return stringOf(out);
}

defineBuiltin('hex.decode', { fn: (args) => decodeHex(stringArg('hex.decode', args)) });

// base64UrlDecode(text): the bytes of the base64url `text`, padded or not, or null.
export function base64UrlDecode(text) {
  if (typeof text !== 'string') return null;
  const result = decodeBase64Url(text);
  return result.error === undefined ? Uint8Array.from(result.bytes) : null;
}
