// Encoding builtins: base64, base64url and hex, following OPA / Go semantics.
// Strings are treated as their UTF-8 bytes. Decoding follows Go's padded
// encodings: padding is required and correctly placed, carriage returns and
// line feeds are ignored, and non-zero trailing bits are accepted. Decoded
// bytes that are not valid UTF-8 become U+FFFD, one per invalid byte, as in
// Go's range over a string.

import { defineBuiltin } from '../core/registry.js';
import { operandOf, builtinError } from '../core/operands.js';

const STD_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const URL_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const HEX_DIGITS = '0123456789abcdef';
const REPLACEMENT = 0xfffd;

/** The UTF-8 bytes of `s`; a lone surrogate encodes as U+FFFD. */
function utf8Bytes(s) {
  const bytes = [];
  for (let i = 0; i < s.length; i++) {
    let cp = s.charCodeAt(i);
    if (cp >= 0xd800 && cp <= 0xdbff) {
      const next = i + 1 < s.length ? s.charCodeAt(i + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        cp = 0x10000 + ((cp - 0xd800) << 10) + (next - 0xdc00);
        i++;
      } else {
        cp = REPLACEMENT;
      }
    } else if (cp >= 0xdc00 && cp <= 0xdfff) {
      cp = REPLACEMENT;
    }
    if (cp < 0x80) bytes.push(cp);
    else if (cp < 0x800) bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) {
      bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    } else {
      bytes.push(
        0xf0 | (cp >> 18),
        0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f),
      );
    }
  }
  return bytes;
}

/** Length of the valid UTF-8 sequence starting at `i`, or 0 if there is none. */
function utf8SeqLen(bytes, i) {
  const b0 = bytes[i];
  if (b0 < 0x80) return 1;
  const cont = (j) => i + j < bytes.length && bytes[i + j] >= 0x80 && bytes[i + j] <= 0xbf;
  const second = i + 1 < bytes.length ? bytes[i + 1] : -1;
  if (b0 >= 0xc2 && b0 <= 0xdf) return cont(1) ? 2 : 0;
  if (b0 === 0xe0) return second >= 0xa0 && second <= 0xbf && cont(2) ? 3 : 0;
  if (b0 >= 0xe1 && b0 <= 0xec) return cont(1) && cont(2) ? 3 : 0;
  if (b0 === 0xed) return second >= 0x80 && second <= 0x9f && cont(2) ? 3 : 0;
  if (b0 >= 0xee && b0 <= 0xef) return cont(1) && cont(2) ? 3 : 0;
  if (b0 === 0xf0) return second >= 0x90 && second <= 0xbf && cont(2) && cont(3) ? 4 : 0;
  if (b0 >= 0xf1 && b0 <= 0xf3) return cont(1) && cont(2) && cont(3) ? 4 : 0;
  if (b0 === 0xf4) return second >= 0x80 && second <= 0x8f && cont(2) && cont(3) ? 4 : 0;
  return 0;
}

/** The string of UTF-8 `bytes`; each invalid byte becomes one U+FFFD. */
function bytesToString(bytes) {
  let out = '';
  let i = 0;
  while (i < bytes.length) {
    const len = utf8SeqLen(bytes, i);
    if (len === 0) {
      out += '\ufffd';
      i++;
      continue;
    }
    let cp = len === 1 ? bytes[i] : bytes[i] & (0xff >> (len + 1));
    for (let j = 1; j < len; j++) cp = (cp << 6) | (bytes[i + j] & 0x3f);
    out += String.fromCodePoint(cp);
    i += len;
  }
  return out;
}

/** Base64 of `bytes` in `alphabet`, with padding unless `pad` is false. */
function encodeBase64(bytes, alphabet, pad) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const rest = bytes.length - i;
    const n = (bytes[i] << 16) | ((rest > 1 ? bytes[i + 1] : 0) << 8) | (rest > 2 ? bytes[i + 2] : 0);
    out += alphabet[(n >> 18) & 63] + alphabet[(n >> 12) & 63];
    if (rest > 1) out += alphabet[(n >> 6) & 63];
    else if (pad) out += '=';
    if (rest > 2) out += alphabet[n & 63];
    else if (pad) out += '=';
  }
  return out;
}

/**
 * The bytes of the padded base64 string `s` in `alphabet`, or null with the
 * byte offset of the first illegal input, as Go reports it.
 */
function decodeBase64(s, alphabet) {
  const raw = utf8Bytes(s);
  const items = [];
  for (let i = 0; i < raw.length; i++) {
    const byte = raw[i];
    if (byte === 0x0d || byte === 0x0a) continue;
    if (byte === 0x3d) {
      items.push({ value: -1, at: i });
      continue;
    }
    const value = alphabet.indexOf(String.fromCharCode(byte));
    if (value < 0) return { errorAt: i };
    items.push({ value, at: i });
  }
  const firstPad = items.findIndex((item) => item.value < 0);
  let data = items;
  if (firstPad >= 0) {
    const slot = firstPad % 4;
    if (slot < 2) return { errorAt: items[firstPad].at };
    const pads = slot === 2 ? 2 : 1;
    for (let k = 0; k < pads; k++) {
      const item = items[firstPad + k];
      if (item === undefined) return { errorAt: items[firstPad - slot].at };
      if (item.value >= 0) return { errorAt: item.at };
    }
    if (items.length > firstPad + pads) return { errorAt: items[firstPad + pads].at };
    data = items.slice(0, firstPad);
  } else if (items.length % 4 !== 0) {
    return { errorAt: items[items.length - (items.length % 4)].at };
  }
  const bytes = [];
  for (let i = 0; i < data.length; i += 4) {
    const rest = data.length - i;
    const v = (j) => (j < rest ? data[i + j].value : 0);
    const n = (v(0) << 18) | (v(1) << 12) | (v(2) << 6) | v(3);
    bytes.push((n >> 16) & 0xff);
    if (rest > 2) bytes.push((n >> 8) & 0xff);
    if (rest > 3) bytes.push(n & 0xff);
  }
  return { bytes };
}

/** The string operand of builtin `name`. */
function stringArg(name, args) {
  return operandOf(name, 1, args[0], 'string');
}

function base64Decode(name, s, alphabet) {
  const decoded = decodeBase64(s, alphabet);
  if (decoded.bytes === undefined) {
    throw builtinError(name, `illegal base64 data at input byte ${decoded.errorAt}`);
  }
  return bytesToString(decoded.bytes);
}

defineBuiltin('base64.encode', {
  fn: (args) => encodeBase64(utf8Bytes(stringArg('base64.encode', args)), STD_ALPHABET, true),
});

defineBuiltin('base64.decode', {
  fn: (args) => base64Decode('base64.decode', stringArg('base64.decode', args), STD_ALPHABET),
});

defineBuiltin('base64.is_valid', {
  fn: (args) =>
    decodeBase64(stringArg('base64.is_valid', args), STD_ALPHABET).bytes !== undefined,
});

defineBuiltin('base64url.encode', {
  fn: (args) => encodeBase64(utf8Bytes(stringArg('base64url.encode', args)), URL_ALPHABET, true),
});

defineBuiltin('base64url.encode_no_pad', {
  fn: (args) =>
    encodeBase64(utf8Bytes(stringArg('base64url.encode_no_pad', args)), URL_ALPHABET, false),
});

defineBuiltin('base64url.decode', {
  fn: (args) => base64Decode('base64url.decode', stringArg('base64url.decode', args), URL_ALPHABET),
});

defineBuiltin('hex.encode', {
  fn: (args) =>
    utf8Bytes(stringArg('hex.encode', args))
      .map((byte) => HEX_DIGITS[byte >> 4] + HEX_DIGITS[byte & 0x0f])
      .join(''),
});

/** Go's message for a byte that is not a hex digit. */
function invalidHexByte(byte) {
  const hex = byte.toString(16).toUpperCase().padStart(4, '0');
  let shown = '';
  if (byte >= 0x20 && byte <= 0x7e) {
    const ch = String.fromCharCode(byte);
    shown = ` '${ch === "'" || ch === '\\' ? `\\${ch}` : ch}'`;
  }
  return `encoding/hex: invalid byte: U+${hex}${shown}`;
}

defineBuiltin('hex.decode', {
  fn: (args) => {
    const raw = utf8Bytes(stringArg('hex.decode', args));
    const bytes = [];
    for (let i = 0; i + 1 < raw.length; i += 2) {
      const hi = HEX_DIGITS.indexOf(String.fromCharCode(raw[i]).toLowerCase());
      const lo = HEX_DIGITS.indexOf(String.fromCharCode(raw[i + 1]).toLowerCase());
      if (hi < 0) throw builtinError('hex.decode', invalidHexByte(raw[i]));
      if (lo < 0) throw builtinError('hex.decode', invalidHexByte(raw[i + 1]));
      bytes.push((hi << 4) | lo);
    }
    if (raw.length % 2 !== 0) {
      throw builtinError('hex.decode', 'encoding/hex: odd length hex string');
    }
    return bytesToString(bytes);
  },
});
