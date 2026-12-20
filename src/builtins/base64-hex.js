// L070-base64-hex: base64.encode, .decode, .is_valid, base64url.encode, .encode_no_pad, .decode, hex.encode,
// .decode (UTF-8 bytes in strings). Its row is in DESIGN.md "Leaves".
//
// OPA's are Go's encoding/base64 and encoding/hex over the string's UTF-8 bytes: base64 is StdEncoding,
// base64url.encode is URLEncoding, .encode_no_pad is RawURLEncoding, and .decode tries URLEncoding then
// RawURLEncoding, so padded and unpadded text both read. A decoder skips \r and \n and nothing else; bad data
// is Go's `illegal base64 data at input byte <n>`, n the byte offset in the operand where decoding failed (an
// incomplete final quantum fails at its first byte). base64.is_valid is false at once when the byte length is
// no multiple of four, else whether StdEncoding decodes it. Decoded bytes read back as text the Go way: each
// byte that starts no well-formed UTF-8 sequence is one U+FFFD (DESIGN.md "Values": a string is well-formed).

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

const STD = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const REPLACEMENT = String.fromCodePoint(0xfffd);

// The UTF-8 bytes of the well-formed string `s`.
function utf8Of(s) {
  const bytes = [];
  for (const ch of s) {
    const cp = ch.codePointAt(0);
    if (cp < 0x80) bytes.push(cp);
    else if (cp < 0x800) bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 63));
    else if (cp < 0x10000) bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
    else bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
  }
  return bytes;
}

// The text of UTF-8 `bytes`, each byte that starts no well-formed sequence read as U+FFFD (Go's utf8.DecodeRune).
function textOfBytes(bytes) {
  let out = '';
  let i = 0;
  while (i < bytes.length) {
    const b = bytes[i];
    const n = b < 0x80 ? 1 : b >= 0xc2 && b < 0xe0 ? 2 : b >= 0xe0 && b < 0xf0 ? 3 : b >= 0xf0 && b < 0xf5 ? 4 : 0;
    const tail = bytes.slice(i + 1, i + n);
    if (n === 0 || tail.length < n - 1 || tail.some((t) => (t & 0xc0) !== 0x80)) {
      out += REPLACEMENT;
      i += 1;
    } else {
      const cp = n === 1 ? b : tail.reduce((acc, t) => (acc << 6) | (t & 63), b & (0xff >> (n + 1)));
      const ok = (n === 2 || cp >= [0, 0, 0, 0x800, 0x10000][n]) && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff);
      out += ok ? String.fromCodePoint(cp) : REPLACEMENT;
      i += ok ? n : 1;
    }
  }
  return out;
}

// `bytes` in base64 over `alphabet`, padded to a multiple of four when `pad`.
function encode64(bytes, alphabet, pad) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const [a, b, c] = [bytes[i], bytes[i + 1], bytes[i + 2]];
    out += alphabet[a >> 2] + alphabet[((a & 3) << 4) | ((b ?? 0) >> 4)];
    if (b === undefined) out += pad ? '==' : '';
    else if (c === undefined) out += alphabet[(b & 15) << 2] + (pad ? '=' : '');
    else out += alphabet[((b & 15) << 2) | (c >> 6)] + alphabet[c & 63];
  }
  return out;
}

// One quantum's bytes from its symbol values `v` (2, 3 or 4 of them).
function quantumBytes(v) {
  const out = [(v[0] << 2) | (v[1] >> 4)];
  if (v.length > 2) out.push(((v[1] & 15) << 4) | (v[2] >> 2));
  if (v.length > 3) out.push(((v[2] & 3) << 6) | v[3]);
  return out;
}

// The bytes of base64 `text` over `alphabet` (padded form when `pad`), or {error: <byte offset>} as Go's decoder
// reports it: \r and \n are skipped, an unknown byte fails at itself, padding only closes the last quantum, and
// a final quantum short of its form (or a lone symbol, unpadded) fails at its first byte.
function decode64(text, alphabet, pad) {
  const src = utf8Of(text);
  const value = new Map([...alphabet].map((ch, i) => [ch.charCodeAt(0), i]));
  const out = [];
  let quantum = [];
  let start = 0;
  let closed = false;
  for (let i = 0; i < src.length; i += 1) {
    const byte = src[i];
    if (byte === 0x0d || byte === 0x0a) continue;
    if (closed) return { error: i };
    if (quantum.length === 0) start = i;
    if (byte === 0x3d && pad) {
      if (quantum.length < 2) return { error: i };
      if (quantum.length === 2) {
        const skip = src.slice(i + 1).findIndex((b) => b !== 0x0d && b !== 0x0a);
        if (skip < 0 || src[i + 1 + skip] !== 0x3d) return { error: start };
        i += skip + 1;
      }
      out.push(...quantumBytes(quantum));
      quantum = [];
      closed = true;
    } else if (value.has(byte)) {
      quantum.push(value.get(byte));
      if (quantum.length === 4) {
        out.push(...quantumBytes(quantum));
        quantum = [];
      }
    } else {
      return { error: i };
    }
  }
  if (quantum.length === 0) return { bytes: out };
  if (!pad && quantum.length > 1) return { bytes: [...out, ...quantumBytes(quantum)] };
  return { error: start };
}

const illegal = (name, offset) => builtinError(name, `illegal base64 data at input byte ${offset}`);

// The string operand of the one-argument builtin `name`.
const operand = (name, args) => operandOf(name, 1, args[0], 'string');

/** The bytes of the base64url `text`, padded or not, or null. */
export function base64UrlDecode(text) {
  const padded = decode64(text, URL, true);
  if (padded.bytes !== undefined) return Uint8Array.from(padded.bytes);
  const raw = decode64(text, URL, false);
  return raw.bytes === undefined ? null : Uint8Array.from(raw.bytes);
}

defineBuiltin('base64.encode', { fn: (args) => encode64(utf8Of(operand('base64.encode', args)), STD, true) });

defineBuiltin('base64.decode', {
  fn: (args) => {
    const decoded = decode64(operand('base64.decode', args), STD, true);
    if (decoded.bytes === undefined) throw illegal('base64.decode', decoded.error);
    return textOfBytes(decoded.bytes);
  },
});

defineBuiltin('base64.is_valid', {
  fn: (args) => {
    const text = operand('base64.is_valid', args);
    return utf8Of(text).length % 4 === 0 && decode64(text, STD, true).bytes !== undefined;
  },
});

defineBuiltin('base64url.encode', { fn: (args) => encode64(utf8Of(operand('base64url.encode', args)), URL, true) });

defineBuiltin('base64url.encode_no_pad', {
  fn: (args) => encode64(utf8Of(operand('base64url.encode_no_pad', args)), URL, false),
});

defineBuiltin('base64url.decode', {
  fn: (args) => {
    const text = operand('base64url.decode', args);
    const padded = decode64(text, URL, true);
    if (padded.bytes !== undefined) return textOfBytes(padded.bytes);
    const raw = decode64(text, URL, false);
    if (raw.bytes === undefined) throw illegal('base64url.decode', raw.error);
    return textOfBytes(raw.bytes);
  },
});

defineBuiltin('hex.encode', {
  fn: (args) => utf8Of(operand('hex.encode', args)).map((b) => b.toString(16).padStart(2, '0')).join(''),
});

// A hex digit byte's value, or -1.
function hexValue(byte) {
  if (byte >= 0x30 && byte <= 0x39) return byte - 0x30;
  if (byte >= 0x61 && byte <= 0x66) return byte - 0x61 + 10;
  if (byte >= 0x41 && byte <= 0x46) return byte - 0x41 + 10;
  return -1;
}

// Go's `invalid byte: %#U` for a byte: its U+ form, with the character quoted when it is printable ASCII.
function invalidByte(byte) {
  const form = `U+${byte.toString(16).toUpperCase().padStart(4, '0')}`;
  if (byte < 0x20 || byte > 0x7e) return form;
  const ch = String.fromCharCode(byte);
  return `${form} '${ch === "'" || ch === '\\' ? `\\${ch}` : ch}'`;
}

defineBuiltin('hex.decode', {
  fn: (args) => {
    const src = utf8Of(operand('hex.decode', args));
    const out = [];
    for (let i = 0; i + 1 < src.length; i += 2) {
      const [hi, lo] = [hexValue(src[i]), hexValue(src[i + 1])];
      const bad = hi < 0 ? src[i] : lo < 0 ? src[i + 1] : -1;
      if (bad >= 0) throw builtinError('hex.decode', `encoding/hex: invalid byte: ${invalidByte(bad)}`);
      out.push((hi << 4) | lo);
    }
    if (src.length % 2 === 1) throw builtinError('hex.decode', 'encoding/hex: odd length hex string');
    return textOfBytes(out);
  },
});
