// L070-base64-hex: base64.encode, .decode, .is_valid, base64url.encode, .encode_no_pad, .decode, hex.encode,
// .decode (UTF-8 bytes in strings). Its row is in DESIGN.md "Leaves".
//
// OPA's eight are Go's encoding/base64 (StdEncoding, URLEncoding, RawURLEncoding) and encoding/hex over the
// string's UTF-8 bytes. Decoding follows Go's decodeQuantum exactly: CR and LF are skipped anywhere, padding
// is required by the padded encodings and refused by the raw one, trailing padding bits are not checked (the
// encodings are not Strict), and a failure is `illegal base64 data at input byte <n>` with Go's offset into
// the input bytes. base64url.decode takes the text with or without padding the way OPA does it: '=' is
// appended until the byte length is a multiple of four, then URLEncoding reads the result (so a lone '='
// already present can complete the padding, and CR/LF count towards the length). base64.is_valid is OPA's:
// the byte length must be a multiple of four and StdEncoding must decode the text.
//
// A decoded byte string becomes a Rego string the way Go reads it: each invalid UTF-8 byte is one U+FFFD
// (utf8.DecodeRune's acceptance ranges, so an overlong form, a surrogate half or a truncated sequence is
// replaced byte by byte), which is also how count() then counts it. Encoding reads the well-formed string's
// code points and writes their UTF-8 bytes. hex.decode fails in Go's words: `encoding/hex: invalid byte:
// U+0067 'g'` (fmt's %#U of the byte), or `encoding/hex: odd length hex string`.

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

const STD = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const HEX = '0123456789abcdef';

/** The UTF-8 bytes of the well-formed string `text`. */
function utf8Bytes(text) {
  const bytes = [];
  for (const point of text) {
    const cp = point.codePointAt(0);
    if (cp < 0x80) bytes.push(cp);
    else if (cp < 0x800) bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    else bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
  }
  return bytes;
}

// Go's utf8 acceptance ranges: for a leading byte, the sequence length and the second byte's range.
function acceptRange(first) {
  if (first >= 0xc2 && first <= 0xdf) return [2, 0x80, 0xbf];
  if (first === 0xe0) return [3, 0xa0, 0xbf];
  if (first >= 0xe1 && first <= 0xec) return [3, 0x80, 0xbf];
  if (first === 0xed) return [3, 0x80, 0x9f];
  if (first >= 0xee && first <= 0xef) return [3, 0x80, 0xbf];
  if (first === 0xf0) return [4, 0x90, 0xbf];
  if (first >= 0xf1 && first <= 0xf3) return [4, 0x80, 0xbf];
  if (first === 0xf4) return [4, 0x80, 0x8f];
  return null;
}

/** One rune of `bytes` at `i` as [code point, width], Go's utf8.DecodeRune: invalid is U+FFFD, width 1. */
function decodeRune(bytes, i) {
  const first = bytes[i];
  if (first < 0x80) return [first, 1];
  const range = acceptRange(first);
  if (range === null) return [0xfffd, 1];
  const [size, lo, hi] = range;
  if (i + size > bytes.length) return [0xfffd, 1];
  const second = bytes[i + 1];
  if (second < lo || second > hi) return [0xfffd, 1];
  let cp = first & (0x7f >> size);
  cp = (cp << 6) | (second & 0x3f);
  for (let k = 2; k < size; k++) {
    const cont = bytes[i + k];
    if (cont < 0x80 || cont > 0xbf) return [0xfffd, 1];
    cp = (cp << 6) | (cont & 0x3f);
  }
  return [cp, size];
}

/** The string Go reads from `bytes`: valid UTF-8 as itself, each invalid byte one U+FFFD. */
function stringOfBytes(bytes) {
  const points = [];
  for (let i = 0; i < bytes.length;) {
    const [cp, width] = decodeRune(bytes, i);
    points.push(cp);
    i += width;
  }
  let text = '';
  for (let i = 0; i < points.length; i += 8192) text += String.fromCodePoint(...points.slice(i, i + 8192));
  return text;
}

/** `bytes` in the base64 `alphabet`, with '=' padding when `pad`. */
function encodeBase64(bytes, alphabet, pad) {
  let text = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const rest = bytes.length - i;
    const val = (bytes[i] << 16) | ((rest > 1 ? bytes[i + 1] : 0) << 8) | (rest > 2 ? bytes[i + 2] : 0);
    text += alphabet[(val >> 18) & 63] + alphabet[(val >> 12) & 63];
    text += rest > 1 ? alphabet[(val >> 6) & 63] : (pad ? '=' : '');
    text += rest > 2 ? alphabet[val & 63] : (pad ? '=' : '');
  }
  return text;
}

/** The symbol values of the base64 `alphabet`, by byte. */
function decodeMap(alphabet) {
  const map = new Map();
  for (let i = 0; i < alphabet.length; i++) map.set(alphabet.charCodeAt(i), i);
  return map;
}

const STD_MAP = decodeMap(STD);
const URL_MAP = decodeMap(URL);

/**
 * Go's base64 decoding of `bytes` under `map`, padded or raw: the decoded bytes, or the CorruptInputError
 * offset of the failure. One quantum of four symbols at a time, CR and LF skipped, as decodeQuantum does it.
 */
function decodeBase64(bytes, map, padded) {
  const out = [];
  let si = 0;
  while (si < bytes.length) {
    const dbuf = [0, 0, 0, 0];
    let dlen = 4;
    for (let j = 0; j < 4; j++) {
      if (si === bytes.length) {
        if (j === 0) return { bytes: out };
        if (j === 1 || padded) return { error: si - j };
        dlen = j;
        break;
      }
      const input = bytes[si];
      si += 1;
      const value = map.get(input);
      if (value !== undefined) {
        dbuf[j] = value;
        continue;
      }
      if (input === 0x0a || input === 0x0d) {
        j -= 1;
        continue;
      }
      if (!padded || input !== 0x3d) return { error: si - 1 };
      if (j < 2) return { error: si - 1 };
      if (j === 2) {
        while (si < bytes.length && (bytes[si] === 0x0a || bytes[si] === 0x0d)) si += 1;
        if (si === bytes.length) return { error: bytes.length };
        if (bytes[si] !== 0x3d) return { error: si - 1 };
        si += 1;
      }
      while (si < bytes.length && (bytes[si] === 0x0a || bytes[si] === 0x0d)) si += 1;
      if (si < bytes.length) return { error: si };
      dlen = j;
      break;
    }
    const val = (dbuf[0] << 18) | (dbuf[1] << 12) | (dbuf[2] << 6) | dbuf[3];
    out.push((val >> 16) & 0xff);
    if (dlen > 2) out.push((val >> 8) & 0xff);
    if (dlen > 3) out.push(val & 0xff);
  }
  return { bytes: out };
}

/** The one string operand of `name`. */
function operand(name, args) {
  return operandOf(name, 1, args[0], 'string');
}

/** A base64 encode builtin over `alphabet`, padded or not. */
function encoder(name, alphabet, pad) {
  return (args) => encodeBase64(utf8Bytes(operand(name, args)), alphabet, pad);
}

/** A base64 decode builtin: Go's error, in OPA's words, when the text does not decode. */
function decoder(name, map, padded) {
  return (args) => {
    const result = decodeBase64(utf8Bytes(operand(name, args)), map, padded);
    if (result.error !== undefined) throw builtinError(name, `illegal base64 data at input byte ${result.error}`);
    return stringOfBytes(result.bytes);
  };
}

/** OPA's base64url decoding: pad with '=' to a multiple of four bytes, then URLEncoding. */
function decodeBase64Url(text) {
  const bytes = utf8Bytes(text);
  const rest = bytes.length % 4;
  if (rest !== 0) for (let i = rest; i < 4; i++) bytes.push(0x3d);
  return decodeBase64(bytes, URL_MAP, true);
}

// base64UrlDecode(text): the bytes of the base64url `text`, padded or not, or null.
export function base64UrlDecode(text) {
  const result = decodeBase64Url(text);
  return result.error === undefined ? Uint8Array.from(result.bytes) : null;
}

function base64UrlDecodeBuiltin(args) {
  const result = decodeBase64Url(operand('base64url.decode', args));
  if (result.error !== undefined) {
    throw builtinError('base64url.decode', `illegal base64 data at input byte ${result.error}`);
  }
  return stringOfBytes(result.bytes);
}

/** fmt's %#U of a byte: `U+0067 'g'`, with Go's escapes, and no quoted form when the byte is not printable. */
function quoteByte(byte) {
  const escapes = { 7: '\\a', 8: '\\b', 9: '\\t', 10: '\\n', 11: '\\v', 12: '\\f', 13: '\\r', 39: "\\'", 92: '\\\\' };
  const head = `U+${byte.toString(16).toUpperCase().padStart(4, '0')}`;
  if (escapes[byte] !== undefined) return `${head} '${escapes[byte]}'`;
  const printable = (byte >= 0x20 && byte <= 0x7e) || (byte >= 0xa1 && byte !== 0xad);
  return printable ? `${head} '${String.fromCodePoint(byte)}'` : head;
}

/** The value of a hex digit byte, or -1. */
function hexValue(byte) {
  if (byte >= 0x30 && byte <= 0x39) return byte - 0x30;
  if (byte >= 0x61 && byte <= 0x66) return byte - 0x61 + 10;
  if (byte >= 0x41 && byte <= 0x46) return byte - 0x41 + 10;
  return -1;
}

function hexDecode(args) {
  const bytes = utf8Bytes(operand('hex.decode', args));
  const out = [];
  for (let i = 0; i < bytes.length; i += 2) {
    if (i + 1 === bytes.length) {
      // Go checks the last byte before reporting the odd length: an invalid byte is the earlier problem.
      if (hexValue(bytes[i]) < 0) {
        throw builtinError('hex.decode', `encoding/hex: invalid byte: ${quoteByte(bytes[i])}`);
      }
      throw builtinError('hex.decode', 'encoding/hex: odd length hex string');
    }
    const hi = hexValue(bytes[i]);
    if (hi < 0) throw builtinError('hex.decode', `encoding/hex: invalid byte: ${quoteByte(bytes[i])}`);
    const lo = hexValue(bytes[i + 1]);
    if (lo < 0) throw builtinError('hex.decode', `encoding/hex: invalid byte: ${quoteByte(bytes[i + 1])}`);
    out.push((hi << 4) | lo);
  }
  return stringOfBytes(out);
}

defineBuiltin('base64.encode', { fn: encoder('base64.encode', STD, true) });
defineBuiltin('base64.decode', { fn: decoder('base64.decode', STD_MAP, true) });
defineBuiltin('base64.is_valid', {
  fn: (args) => {
    const bytes = utf8Bytes(operand('base64.is_valid', args));
    return bytes.length % 4 === 0 && decodeBase64(bytes, STD_MAP, true).error === undefined;
  },
});
defineBuiltin('base64url.encode', { fn: encoder('base64url.encode', URL, true) });
defineBuiltin('base64url.encode_no_pad', { fn: encoder('base64url.encode_no_pad', URL, false) });
defineBuiltin('base64url.decode', { fn: base64UrlDecodeBuiltin });
defineBuiltin('hex.encode', {
  fn: (args) => utf8Bytes(operand('hex.encode', args)).map((b) => HEX[b >> 4] + HEX[b & 15]).join(''),
});
defineBuiltin('hex.decode', { fn: hexDecode });
