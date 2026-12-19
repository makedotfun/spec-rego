// L070-base64-hex: base64.encode, .decode, .is_valid, base64url.encode, .encode_no_pad, .decode, hex.encode,
// .decode (UTF-8 bytes in strings). Its row is in DESIGN.md "Leaves".
//
// Go's encoding/base64 and encoding/hex over the operand string's UTF-8 bytes, as OPA calls them.
// base64.encode is the standard alphabet with padding, base64url.encode the URL alphabet with padding and
// base64url.encode_no_pad without; base64.decode wants the padded standard form (carriage returns and
// newlines ignored, as Go ignores them) and base64.is_valid answers whether it would decode.
// base64url.decode takes the URL alphabet padded or not. A malformed input is eval_builtin_error with Go's
// message (`illegal base64 data at input byte N`, N a byte offset; `encoding/hex: invalid byte: U+0067 'g'`;
// `encoding/hex: odd length hex string`); strict mode raises it, non-strict mode leaves the call undefined
// (DESIGN.md "Builtin errors"). Decoded bytes become a string the way Go reads them: each invalid UTF-8
// byte is one U+FFFD, so count of a decoded binary string counts those bytes one by one. A non-string
// operand is eval_type_error. base64UrlDecode(text) is the export the JWT leaf (L088) builds on: the bytes
// of a base64url text, padded or not, or null when it is not one.

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

const STD = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const HEX = '0123456789abcdef';

// The UTF-8 bytes of a well-formed string, code point by code point.
function utf8(s) {
  const bytes = [];
  for (const ch of s) {
    const cp = ch.codePointAt(0);
    if (cp < 0x80) bytes.push(cp);
    else if (cp < 0x800) bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    else bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
  }
  return Uint8Array.from(bytes);
}

// The second byte's range for a multi-byte lead, Go's utf8 accept ranges: [size, low, high] or null.
function leadOf(b) {
  if (b >= 0xc2 && b <= 0xdf) return [2, 0x80, 0xbf];
  if (b === 0xe0) return [3, 0xa0, 0xbf];
  if (b >= 0xe1 && b <= 0xec) return [3, 0x80, 0xbf];
  if (b === 0xed) return [3, 0x80, 0x9f];
  if (b === 0xee || b === 0xef) return [3, 0x80, 0xbf];
  if (b === 0xf0) return [4, 0x90, 0xbf];
  if (b >= 0xf1 && b <= 0xf3) return [4, 0x80, 0xbf];
  if (b === 0xf4) return [4, 0x80, 0x8f];
  return null;
}

// Bytes as a string the way Go reads them: a valid UTF-8 sequence is its code point, every other byte is
// one U+FFFD (utf8.DecodeRune's RuneError of size 1).
function fromUtf8(bytes) {
  let out = '';
  let i = 0;
  while (i < bytes.length) {
    const b = bytes[i];
    if (b < 0x80) { out += String.fromCodePoint(b); i += 1; continue; }
    const lead = leadOf(b);
    const ok = lead !== null && i + lead[0] <= bytes.length
      && bytes[i + 1] >= lead[1] && bytes[i + 1] <= lead[2]
      && (lead[0] < 3 || (bytes[i + 2] & 0xc0) === 0x80)
      && (lead[0] < 4 || (bytes[i + 3] & 0xc0) === 0x80);
    if (!ok) { out += '�'; i += 1; continue; }
    let cp = b & (0x7f >> lead[0]);
    for (let k = 1; k < lead[0]; k += 1) cp = (cp << 6) | (bytes[i + k] & 0x3f);
    out += String.fromCodePoint(cp);
    i += lead[0];
  }
  return out;
}

function encode64(bytes, alphabet, pad) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const rest = bytes.length - i;
    const word = (bytes[i] << 16) | ((rest > 1 ? bytes[i + 1] : 0) << 8) | (rest > 2 ? bytes[i + 2] : 0);
    out += alphabet[(word >> 18) & 63] + alphabet[(word >> 12) & 63];
    out += rest > 1 ? alphabet[(word >> 6) & 63] : (pad ? '=' : '');
    out += rest > 2 ? alphabet[word & 63] : (pad ? '=' : '');
  }
  return out;
}

// The sextet values of `bytes` in `alphabet`, or {error: offset} at the first byte Go refuses. Padding is
// Go's: '=' only closes the final quantum (two sextets and '==', or three and '='), and a padded encoding
// whose last quantum is short is refused at that quantum's start. With `raw`, a final short quantum of two
// or three sextets also stands, and padding may be present or absent. Carriage returns and newlines are
// skipped when `skipNewlines` (the standard decoder), never in the URL one.
function sextets(bytes, alphabet, raw, skipNewlines) {
  const table = new Map([...alphabet].map((ch, i) => [ch.charCodeAt(0), i]));
  const values = [];
  let padAt = -1;
  for (let i = 0; i < bytes.length; i += 1) {
    const b = bytes[i];
    if (skipNewlines && (b === 0x0d || b === 0x0a)) continue;
    if (b === 0x3d) { // '='
      if (padAt === -1) padAt = i;
      values.push(-1);
      continue;
    }
    if (padAt !== -1 || !table.has(b)) return { error: padAt !== -1 && table.has(b) ? padAt : i };
    values.push(table.get(b));
  }
  const pads = padAt === -1 ? 0 : values.filter((v) => v === -1).length;
  const data = values.length - pads;
  if (pads > 2 || (pads > 0 && values.length % 4 !== 0) || data % 4 === 1) {
    return { error: padAt === -1 ? bytes.length - (data % 4) : padAt };
  }
  if (!raw && values.length % 4 !== 0) return { error: bytes.length - (values.length % 4) };
  return { values: values.slice(0, data) };
}

function decode64(bytes, alphabet, raw, skipNewlines) {
  const got = sextets(bytes, alphabet, raw, skipNewlines);
  if (got.error !== undefined) return got;
  const values = got.values;
  const out = [];
  for (let i = 0; i < values.length; i += 4) {
    const rest = values.length - i;
    const word = (values[i] << 18) | (values[i + 1] << 12)
      | ((rest > 2 ? values[i + 2] : 0) << 6) | (rest > 3 ? values[i + 3] : 0);
    out.push((word >> 16) & 0xff);
    if (rest > 2) out.push((word >> 8) & 0xff);
    if (rest > 3) out.push(word & 0xff);
  }
  return { bytes: Uint8Array.from(out) };
}

const stringOf = (name, value) => operandOf(name, 1, value, 'string');

function decoder(name, alphabet, raw, skipNewlines) {
  return ([value]) => {
    const got = decode64(utf8(stringOf(name, value)), alphabet, raw, skipNewlines);
    if (got.error !== undefined) throw builtinError(name, `illegal base64 data at input byte ${got.error}`);
    return fromUtf8(got.bytes);
  };
}

defineBuiltin('base64.encode', { fn: ([v]) => encode64(utf8(stringOf('base64.encode', v)), STD, true) });
defineBuiltin('base64.decode', { fn: decoder('base64.decode', STD, false, true) });
defineBuiltin('base64.is_valid', {
  fn: ([v]) => decode64(utf8(stringOf('base64.is_valid', v)), STD, false, true).error === undefined,
});
defineBuiltin('base64url.encode', { fn: ([v]) => encode64(utf8(stringOf('base64url.encode', v)), URL, true) });
defineBuiltin('base64url.encode_no_pad', {
  fn: ([v]) => encode64(utf8(stringOf('base64url.encode_no_pad', v)), URL, false),
});
defineBuiltin('base64url.decode', { fn: decoder('base64url.decode', URL, true, false) });
defineBuiltin('hex.encode', {
  fn: ([v]) => [...utf8(stringOf('hex.encode', v))].map((b) => HEX[b >> 4] + HEX[b & 15]).join(''),
});
defineBuiltin('hex.decode', {
  fn: ([value]) => {
    const bytes = utf8(stringOf('hex.decode', value));
    const nibble = (b) => {
      if (b >= 0x30 && b <= 0x39) return b - 0x30;
      if (b >= 0x61 && b <= 0x66) return b - 0x61 + 10;
      if (b >= 0x41 && b <= 0x46) return b - 0x41 + 10;
      return -1;
    };
    const out = [];
    for (let i = 0; i + 1 < bytes.length; i += 2) {
      const hi = nibble(bytes[i]);
      const lo = nibble(bytes[i + 1]);
      const bad = hi === -1 ? bytes[i] : (lo === -1 ? bytes[i + 1] : -1);
      if (bad !== -1) throw builtinError('hex.decode', `encoding/hex: invalid byte: ${runeText(bad)}`);
      out.push((hi << 4) | lo);
    }
    if (bytes.length % 2 === 1) {
      const last = bytes[bytes.length - 1];
      if (nibble(last) === -1) throw builtinError('hex.decode', `encoding/hex: invalid byte: ${runeText(last)}`);
      throw builtinError('hex.decode', 'encoding/hex: odd length hex string');
    }
    return fromUtf8(Uint8Array.from(out));
  },
});

// A byte as Go's %#U writes it: U+0067 'g' when printable, U+0000 alone when not.
function runeText(b) {
  const hex = b.toString(16).toUpperCase().padStart(4, '0');
  const printable = b >= 0x20 && b !== 0x7f;
  if (!printable) return `U+${hex}`;
  const ch = b === 0x27 ? "\\'" : (b === 0x5c ? '\\\\' : String.fromCodePoint(b));
  return `U+${hex} '${ch}'`;
}

/** base64UrlDecode(text): the bytes of the base64url `text`, padded or not, or null. */
export function base64UrlDecode(text) {
  if (typeof text !== 'string') return null;
  const got = decode64(utf8(text), URL, true, false);
  return got.error === undefined ? got.bytes : null;
}
