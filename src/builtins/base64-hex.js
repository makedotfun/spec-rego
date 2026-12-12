// L070-base64-hex: base64.encode, .decode, .is_valid, base64url.encode, .encode_no_pad, .decode, hex.encode
// and .decode, with Go's messages. Strings are UTF-8 bytes; bytes that are not UTF-8 read back as U+FFFD, one
// per bad byte, as a Go string ranges. base64url.decode takes its text padded or not.

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

/** The UTF-8 bytes of `s` (a lone surrogate is U+FFFD). */
export function utf8Encode(s) {
  const bytes = [];
  for (const ch of s) {
    let cp = ch.codePointAt(0);
    if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
    if (cp < 0x80) bytes.push(cp);
    else if (cp < 0x800) bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 63));
    else if (cp < 0x10000) bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
    else bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
  }
  return Uint8Array.from(bytes);
}

// [first byte low, high, second byte low, high, length] of a well-formed UTF-8 sequence.
const SEQUENCES = [
  [0xc2, 0xdf, 0x80, 0xbf, 2], [0xe0, 0xe0, 0xa0, 0xbf, 3], [0xe1, 0xec, 0x80, 0xbf, 3],
  [0xed, 0xed, 0x80, 0x9f, 3], [0xee, 0xef, 0x80, 0xbf, 3], [0xf0, 0xf0, 0x90, 0xbf, 4],
  [0xf1, 0xf3, 0x80, 0xbf, 4], [0xf4, 0xf4, 0x80, 0x8f, 4],
];

function sequenceLength(bytes, i) {
  for (const [lo, hi, lo2, hi2, len] of SEQUENCES) {
    if (bytes[i] < lo || bytes[i] > hi || bytes[i + 1] < lo2 || bytes[i + 1] > hi2) continue;
    let ok = true;
    for (let j = 2; j < len; j++) ok = ok && bytes[i + j] >= 0x80 && bytes[i + j] <= 0xbf;
    if (ok) return len;
  }
  return 0;
}

/** The string of the UTF-8 `bytes`, a bad byte as U+FFFD. */
export function utf8Decode(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length;) {
    const b = bytes[i];
    if (b < 0x80) {
      out += String.fromCharCode(b);
      i++;
      continue;
    }
    const len = sequenceLength(bytes, i);
    if (len === 0) {
      out += '\ufffd';
      i++;
      continue;
    }
    let cp = b & (0x7f >> len);
    for (let j = 1; j < len; j++) cp = (cp << 6) | (bytes[i + j] & 63);
    out += String.fromCodePoint(cp);
    i += len;
  }
  return out;
}

const STD = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

function encodeB64(bytes, alphabet, pad) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = bytes.length - i;
    const v = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    out += alphabet[(v >> 18) & 63] + alphabet[(v >> 12) & 63];
    out += n > 1 ? alphabet[(v >> 6) & 63] : pad ? '=' : '';
    out += n > 2 ? alphabet[v & 63] : pad ? '=' : '';
  }
  return out;
}

// The bytes of a base64 text, or {error: index} in Go's CorruptInputError terms. Newlines are skipped, as Go
// skips them. A flexible text is padded out to a multiple of four first, as base64url.decode pads it.
function decodeB64(text, alphabet, flexible) {
  const items = [];
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== '\r' && text[i] !== '\n') items.push({ ch: text[i], at: i });
  }
  if (flexible) {
    while (items.length % 4 !== 0) items.push({ ch: '=', at: text.length + items.length % 4 });
  }
  const bytes = [];
  let j = 0;
  let quantumAt = 0;
  const dbuf = [0, 0, 0, 0];
  for (let pos = 0; pos < items.length; pos++) {
    const { ch, at } = items[pos];
    const value = alphabet.indexOf(ch);
    if (value >= 0) {
      if (j === 0) quantumAt = at;
      dbuf[j++] = value;
      if (j === 4) {
        bytes.push((dbuf[0] << 2) | (dbuf[1] >> 4), ((dbuf[1] & 15) << 4) | (dbuf[2] >> 2),
          ((dbuf[2] & 3) << 6) | dbuf[3]);
        j = 0;
      }
      continue;
    }
    if (ch !== '=') return { error: at };
    if (j < 2) return { error: at };
    if (j === 2) {
      const next = items[pos + 1];
      if (next === undefined) return { error: text.length };
      if (next.ch !== '=') return { error: at };
      pos++;
      bytes.push((dbuf[0] << 2) | (dbuf[1] >> 4));
    } else {
      bytes.push((dbuf[0] << 2) | (dbuf[1] >> 4), ((dbuf[1] & 15) << 4) | (dbuf[2] >> 2));
    }
    if (pos + 1 < items.length) return { error: items[pos + 1].at };
    return { bytes: Uint8Array.from(bytes) };
  }
  if (j !== 0) return { error: quantumAt };
  return { bytes: Uint8Array.from(bytes) };
}

/** base64UrlDecode(text): the bytes of the base64url `text`, padded or not, or null. */
export function base64UrlDecode(text) {
  const result = decodeB64(text, URL, true);
  return result.bytes ?? null;
}

/** The input byte Go's base64url decoder refuses in `text`, or -1 when it decodes. */
export function base64UrlErrorIndex(text) {
  return decodeB64(text, URL, true).error ?? -1;
}

function stringOperand(name, value) {
  return operandOf(name, 1, value, 'string');
}

function decodeBuiltin(name, text, alphabet, flexible) {
  stringOperand(name, text);
  const result = decodeB64(text, alphabet, flexible);
  if (result.error !== undefined) throw builtinError(name, `illegal base64 data at input byte ${result.error}`);
  return utf8Decode(result.bytes);
}

const HEX = '0123456789abcdef';

function hexEncode(text) {
  stringOperand('hex.encode', text);
  return [...utf8Encode(text)].map((b) => HEX[b >> 4] + HEX[b & 15]).join('');
}

function hexByteError(byte) {
  const printable = (byte >= 0x20 && byte < 0x7f) || (byte >= 0xa1 && byte !== 0xad);
  const quoted = printable ? ` '${String.fromCharCode(byte).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'` : '';
  return `encoding/hex: invalid byte: U+${byte.toString(16).toUpperCase().padStart(4, '0')}${quoted}`;
}

function hexDecode(text) {
  stringOperand('hex.decode', text);
  const source = utf8Encode(text);
  const bytes = [];
  const digit = (byte) => HEX.indexOf(String.fromCharCode(byte).toLowerCase());
  for (let i = 0; i + 1 < source.length; i += 2) {
    const hi = digit(source[i]);
    if (hi < 0) throw builtinError('hex.decode', hexByteError(source[i]));
    const lo = digit(source[i + 1]);
    if (lo < 0) throw builtinError('hex.decode', hexByteError(source[i + 1]));
    bytes.push((hi << 4) | lo);
  }
  if (source.length % 2 !== 0) throw builtinError('hex.decode', 'encoding/hex: odd length hex string');
  return utf8Decode(Uint8Array.from(bytes));
}

defineBuiltin('base64.encode', { fn: ([s]) => encodeB64(utf8Encode(stringOperand('base64.encode', s)), STD, true) });
defineBuiltin('base64.decode', { fn: ([s]) => decodeBuiltin('base64.decode', s, STD, false) });
defineBuiltin('base64.is_valid', {
  fn: ([s]) => decodeB64(stringOperand('base64.is_valid', s), STD, false).error === undefined,
});
defineBuiltin('base64url.encode', { fn: ([s]) => encodeB64(utf8Encode(stringOperand('base64url.encode', s)), URL, true) });
defineBuiltin('base64url.encode_no_pad', {
  fn: ([s]) => encodeB64(utf8Encode(stringOperand('base64url.encode_no_pad', s)), URL, false),
});
defineBuiltin('base64url.decode', { fn: ([s]) => decodeBuiltin('base64url.decode', s, URL, true) });
defineBuiltin('hex.encode', { fn: ([text]) => hexEncode(text) });
defineBuiltin('hex.decode', { fn: ([text]) => hexDecode(text) });
