// L070-base64-hex: base64.encode, .decode, .is_valid, base64url.encode, .encode_no_pad, .decode, hex.encode,
// .decode (UTF-8 bytes in strings). Its row is in DESIGN.md "Leaves".
//
// Matches OPA v1.23.0 (v1/topdown/encoding.go) over Go's encoding/base64 and encoding/hex:
// - Strings are their UTF-8 bytes (a lone surrogate encodes as U+FFFD, as Go's utf8 encoding of a
//   replacement rune); decoded bytes that are not valid UTF-8 become U+FFFD, one per bad byte,
//   as Go's utf8.DecodeRune reports them.
// - base64 is Go's StdEncoding: padded, and decoding ignores only CR and LF. A bad text is an
//   eval_builtin_error with Go's message, `illegal base64 data at input byte <n>`.
// - base64url.encode is Go's URLEncoding (padded), .encode_no_pad the RawURLEncoding, and
//   .decode accepts the text with or without its padding (OPA pads it before decoding).
// - hex.encode is lowercase; hex.decode takes either case and fails with Go's messages,
//   `encoding/hex: odd length hex string` or `encoding/hex: invalid byte: U+0067 'g'`.

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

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
    else bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
  }
  return bytes;
}

// The length of the valid UTF-8 sequence starting at bytes[i], or 0 when there is none (Go's
// utf8.DecodeRune acceptance ranges: no overlong forms, no surrogates, nothing past U+10FFFF).
function utf8SeqLen(bytes, i) {
  const b0 = bytes[i];
  const cont = (j, lo, hi) => j < bytes.length && bytes[j] >= lo && bytes[j] <= hi;
  if (b0 >= 0xc2 && b0 <= 0xdf) return cont(i + 1, 0x80, 0xbf) ? 2 : 0;
  if (b0 === 0xe0) return cont(i + 1, 0xa0, 0xbf) && cont(i + 2, 0x80, 0xbf) ? 3 : 0;
  if (b0 >= 0xe1 && b0 <= 0xec) return cont(i + 1, 0x80, 0xbf) && cont(i + 2, 0x80, 0xbf) ? 3 : 0;
  if (b0 === 0xed) return cont(i + 1, 0x80, 0x9f) && cont(i + 2, 0x80, 0xbf) ? 3 : 0;
  if (b0 >= 0xee && b0 <= 0xef) return cont(i + 1, 0x80, 0xbf) && cont(i + 2, 0x80, 0xbf) ? 3 : 0;
  if (b0 === 0xf0) return cont(i + 1, 0x90, 0xbf) && cont(i + 2, 0x80, 0xbf) && cont(i + 3, 0x80, 0xbf) ? 4 : 0;
  if (b0 >= 0xf1 && b0 <= 0xf3) return cont(i + 1, 0x80, 0xbf) && cont(i + 2, 0x80, 0xbf) && cont(i + 3, 0x80, 0xbf) ? 4 : 0;
  if (b0 === 0xf4) return cont(i + 1, 0x80, 0x8f) && cont(i + 2, 0x80, 0xbf) && cont(i + 3, 0x80, 0xbf) ? 4 : 0;
  return 0;
}

function utf8Text(bytes) {
  let out = '';
  let i = 0;
  while (i < bytes.length) {
    if (bytes[i] < 0x80) {
      out += String.fromCodePoint(bytes[i]);
      i += 1;
      continue;
    }
    const len = utf8SeqLen(bytes, i);
    if (len === 0) {
      out += '�';
      i += 1;
      continue;
    }
    let cp = bytes[i] & (0x7f >> len);
    for (let j = 1; j < len; j += 1) cp = (cp << 6) | (bytes[i + j] & 0x3f);
    out += String.fromCodePoint(cp);
    i += len;
  }
  return out;
}

function encodeBase64(bytes, alphabet, pad) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += alphabet[b0 >> 2] + alphabet[((b0 & 3) << 4) | (b1 >> 4)];
    if (i + 1 < bytes.length) out += alphabet[((b1 & 15) << 2) | (b2 >> 6)];
    else if (pad) out += '=';
    if (i + 2 < bytes.length) out += alphabet[b2 & 63];
    else if (pad) out += '=';
  }
  return out;
}

class Base64Error extends Error {}

// Go's StdEncoding/URLEncoding DecodeString: CR and LF are skipped, padding must complete the
// last quantum and end the text. Throws Base64Error with Go's CorruptInputError message.
function decodeBase64(text, alphabet) {
  const chars = [];
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] !== '\r' && text[i] !== '\n') chars.push({ ch: text[i], pos: i });
  }
  const value = (c) => alphabet.indexOf(c.ch);
  const fail = (pos) => { throw new Base64Error(`illegal base64 data at input byte ${pos}`); };
  const bytes = [];
  for (let i = 0; i < chars.length; i += 4) {
    const group = chars.slice(i, i + 4);
    if (group.length < 4) fail(group[0].pos);
    const [c0, c1, c2, c3] = group;
    if (value(c0) < 0) fail(c0.pos);
    if (value(c1) < 0) fail(c1.pos);
    bytes.push((value(c0) << 2) | (value(c1) >> 4));
    if (c2.ch === '=') {
      if (c3.ch !== '=') fail(c3.pos);
      if (i + 4 < chars.length) fail(chars[i + 4].pos);
      break;
    }
    if (value(c2) < 0) fail(c2.pos);
    bytes.push(((value(c1) & 15) << 4) | (value(c2) >> 2));
    if (c3.ch === '=') {
      if (i + 4 < chars.length) fail(chars[i + 4].pos);
      break;
    }
    if (value(c3) < 0) fail(c3.pos);
    bytes.push(((value(c2) & 3) << 6) | value(c3));
  }
  return bytes;
}

function decodeOrThrow(name, text, alphabet) {
  try {
    return decodeBase64(text, alphabet);
  } catch (e) {
    if (e instanceof Base64Error) throw builtinError(name, e.message);
    throw e;
  }
}

const stringArg = (name, args) => operandOf(name, 1, args[0], 'string');

defineBuiltin('base64.encode', { fn: (args) => encodeBase64(utf8Bytes(stringArg('base64.encode', args)), STD, true) });

defineBuiltin('base64.decode', {
  fn: (args) => utf8Text(decodeOrThrow('base64.decode', stringArg('base64.decode', args), STD)),
});

defineBuiltin('base64.is_valid', {
  fn: (args) => {
    try {
      decodeBase64(stringArg('base64.is_valid', args), STD);
      return true;
    } catch (e) {
      if (e instanceof Base64Error) return false;
      throw e;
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
    const bare = text.replace(/[\r\n]/g, '');
    const padded = bare + '='.repeat((4 - (bare.length % 4)) % 4);
    return utf8Text(decodeOrThrow('base64url.decode', padded, URL));
  },
});

/** base64UrlDecode(text): the bytes of the base64url `text`, padded or not, or null. */
export function base64UrlDecode(text) {
  if (typeof text !== 'string') return null;
  const bare = text.replace(/[\r\n]/g, '');
  const padded = bare + '='.repeat((4 - (bare.length % 4)) % 4);
  try {
    return new Uint8Array(decodeBase64(padded, URL));
  } catch (e) {
    if (e instanceof Base64Error) return null;
    throw e;
  }
}

defineBuiltin('hex.encode', {
  fn: (args) => utf8Bytes(stringArg('hex.encode', args)).map((b) => HEX[b >> 4] + HEX[b & 15]).join(''),
});

function hexValue(ch) {
  if (ch >= '0' && ch <= '9') return ch.charCodeAt(0) - 48;
  if (ch >= 'a' && ch <= 'f') return ch.charCodeAt(0) - 87;
  if (ch >= 'A' && ch <= 'F') return ch.charCodeAt(0) - 55;
  return -1;
}

function invalidHexByte(ch) {
  const cp = ch.codePointAt(0);
  const label = `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`;
  const shown = cp > 0x20 && cp < 0x7f ? ` '${ch}'` : '';
  return `encoding/hex: invalid byte: ${label}${shown}`;
}

defineBuiltin('hex.decode', {
  fn: (args) => {
    const text = stringArg('hex.decode', args);
    const chars = utf8Bytes(text).map((b) => String.fromCharCode(b));
    if (chars.length % 2 === 1) throw builtinError('hex.decode', 'encoding/hex: odd length hex string');
    const bytes = [];
    for (let i = 0; i < chars.length; i += 2) {
      const hi = hexValue(chars[i]);
      if (hi < 0) throw builtinError('hex.decode', invalidHexByte(chars[i]));
      const lo = hexValue(chars[i + 1]);
      if (lo < 0) throw builtinError('hex.decode', invalidHexByte(chars[i + 1]));
      bytes.push((hi << 4) | lo);
    }
    return utf8Text(bytes);
  },
});
