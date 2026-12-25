// L070-base64-hex: base64.encode, .decode, .is_valid, base64url.encode, .encode_no_pad, .decode, hex.encode,
// .decode (UTF-8 bytes in strings). Its row is in DESIGN.md "Leaves".
//
// OPA v1.23.0 over Go's encoding/base64 and encoding/hex, on the string's UTF-8 bytes (a lone surrogate, which
// no Go string holds, reads as U+FFFD). base64.encode is StdEncoding and base64url.encode URLEncoding, both
// padded with '='; base64url.encode_no_pad is RawURLEncoding, unpadded. base64.decode is StdEncoding's decoder:
// padding is required and must complete the last four-character quantum, CR and LF are ignored wherever they
// fall (even between the two '=' of a pad), any other stray byte fails, and the non-zero spare bits of a final
// character are masked, not rejected (the decoder is not Strict). base64url.decode takes the text with or
// without its padding: OPA first appends '=' until the byte length is a multiple of four, then runs
// URLEncoding's decoder, so a pad that does not complete a quantum, or a length that leaves one lone character
// (which the appended pads then follow), is an error. base64.is_valid is whether StdEncoding's decoder accepts
// the string: the empty string and a newline-wrapped encoding are valid, an unpadded one is not. All eight
// take a string operand; a non-string is an eval_type_error. A decode failure is an eval_builtin_error in Go's
// words: `illegal base64 data at input byte <n>`, the offset counting bytes of the (for base64url, padded-out)
// input, or for hex `encoding/hex: invalid byte: U+0067 'g'` (the %#U form, the quoted character only when Go
// prints it, and never backslash-escaped: a quote byte reads U+0027 ''', a backslash U+005C '\') and
// `encoding/hex: odd length hex string` -- an invalid final byte of an odd-length string is
// named before its length. hex.encode writes lowercase; hex.decode takes either case. Decoded bytes that are
// not well-formed UTF-8 read back one U+FFFD per byte that starts no well-formed sequence (Go's
// utf8.DecodeRune), as OPA's count and JSON output see them.

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { STD, URL, decode, encode } from './base64-hex/base64.js';
import { fromBytes, utf8Bytes } from './base64-hex/bytes.js';

const STD = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const HEX = '0123456789abcdef';
const REPLACEMENT = String.fromCodePoint(0xfffd);

/** Byte value to its six-bit value in `alphabet`, or -1 when the byte is not in it. */
function decodeTable(alphabet) {
  const table = new Array(256).fill(-1);
  for (let i = 0; i < alphabet.length; i += 1) table[alphabet.charCodeAt(i)] = i;
  return table;
}

const STD_TABLE = decodeTable(STD);
const URL_TABLE = decodeTable(URL);

/** The UTF-8 bytes of a string, a lone surrogate written as U+FFFD (no Go string holds one). */
function utf8Of(s) {
  const out = [];
  for (const ch of s) {
    let cp = ch.codePointAt(0);
    if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
    const n = cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
    const tail = [];
    for (let k = 1; k < n; k += 1) {
      tail.unshift(0x80 | (cp & 63));
      cp >>= 6;
    }
    out.push(n === 1 ? cp : ((0xff00 >> n) & 0xff) | cp, ...tail);
  }
  return out;
}

/** The text of UTF-8 bytes, each byte that starts no well-formed sequence read as U+FFFD (Go's utf8.DecodeRune). */
function textOf(bytes) {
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

/** `bytes` in `alphabet`, padded with '=' to a four-character quantum when `pad`. */
function encodeBase64(bytes, alphabet, pad) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const remain = bytes.length - i;
    const val = (bytes[i] << 16) | ((remain > 1 ? bytes[i + 1] : 0) << 8) | (remain > 2 ? bytes[i + 2] : 0);
    out += alphabet[val >> 18] + alphabet[(val >> 12) & 63];
    out += remain > 1 ? alphabet[(val >> 6) & 63] : pad ? '=' : '';
    out += remain > 2 ? alphabet[val & 63] : pad ? '=' : '';
  }
  return out;
}

/**
 * Go's base64 decoder over the input bytes `src` and `table`: {bytes} on success, {error} with the byte offset
 * of its CorruptInputError on failure. `padded` is a padded encoding (StdEncoding, URLEncoding); without it a
 * '=' is a stray byte and a final quantum of two or three characters stands. The quantum loop follows Go's
 * decodeQuantum, newline skipping and error offsets included.
 */
function decodeBase64(src, table, padded) {
  const out = [];
  let si = 0;
  while (si < src.length) {
    const dbuf = [0, 0, 0, 0];
    let dlen = 4;
    let trailing = null;
    for (let j = 0; j < 4; j += 1) {
      if (si === src.length) {
        if (j === 0) return { bytes: out };
        if (j === 1 || padded) return { error: si - j };
        dlen = j;
        break;
      }
      const input = src[si];
      si += 1;
      const value = table[input];
      if (value !== -1) {
        dbuf[j] = value;
        continue;
      }
      if (input === 0x0a || input === 0x0d) {
        j -= 1;
        continue;
      }
      if (!padded || input !== 0x3d) return { error: si - 1 };
      // Padding: it must complete this quantum, and only newlines may follow it.
      if (j < 2) return { error: si - 1 };
      if (j === 2) {
        while (si < src.length && (src[si] === 0x0a || src[si] === 0x0d)) si += 1;
        if (si === src.length) return { error: src.length };
        if (src[si] !== 0x3d) return { error: si - 1 };
        si += 1;
      }
      while (si < src.length && (src[si] === 0x0a || src[si] === 0x0d)) si += 1;
      if (si < src.length) trailing = si;
      dlen = j;
      break;
    }
    const val = (dbuf[0] << 18) | (dbuf[1] << 12) | (dbuf[2] << 6) | dbuf[3];
    out.push(val >> 16);
    if (dlen > 2) out.push((val >> 8) & 0xff);
    if (dlen > 3) out.push(val & 0xff);
    if (trailing !== null) return { error: trailing };
  }
  return { bytes: out };
}

/** base64url text decoded as OPA does: '=' appended to a multiple of four bytes, then URLEncoding's decoder. */
function decodeBase64Url(text) {
  const src = utf8Of(text);
  const rest = src.length % 4;
  if (rest !== 0) for (let i = rest; i < 4; i += 1) src.push(0x3d);
  return decodeBase64(src, URL_TABLE, true);
}

// base64UrlDecode(text): the bytes of the base64url `text`, padded or not, or null.
export function base64UrlDecode(text) {
  if (typeof text !== 'string') return null;
  const result = decodeBase64Url(text);
  return result.error === undefined ? Uint8Array.from(result.bytes) : null;
}

/** The string operand of builtin `name`, or its eval_type_error. */
const stringOperand = (name, [value]) => operandOf(name, 1, value, 'string');

/** A decode result as text, or builtin `name`'s eval_builtin_error in Go's words. */
function decodedText(name, result) {
  if (result.error !== undefined) {
    throw builtinError(name, `illegal base64 data at input byte ${result.error}`);
  }
  return textOf(result.bytes);
}

defineBuiltin('base64.encode', {
  fn: (operands) => encodeBase64(utf8Of(stringOperand('base64.encode', operands)), STD, true),
});

defineBuiltin('base64.decode', {
  fn: (operands) => decodedText(
    'base64.decode',
    decodeBase64(utf8Of(stringOperand('base64.decode', operands)), STD_TABLE, true),
  ),
});

defineBuiltin('base64.is_valid', {
  fn: (operands) => decodeBase64(utf8Of(stringOperand('base64.is_valid', operands)), STD_TABLE, true)
    .error === undefined,
});

defineBuiltin('base64url.encode', {
  fn: (operands) => encodeBase64(utf8Of(stringOperand('base64url.encode', operands)), URL, true),
});

defineBuiltin('base64url.encode_no_pad', {
  fn: (operands) => encodeBase64(utf8Of(stringOperand('base64url.encode_no_pad', operands)), URL, false),
});

defineBuiltin('base64url.decode', {
  fn: (operands) => decodedText('base64url.decode', decodeBase64Url(stringOperand('base64url.decode', operands))),
});

/** The value of a hex digit byte, either case, or -1. */
function hexValue(byte) {
  if (byte >= 0x30 && byte <= 0x39) return byte - 0x30;
  if (byte >= 0x61 && byte <= 0x66) return byte - 0x61 + 10;
  if (byte >= 0x41 && byte <= 0x46) return byte - 0x41 + 10;
  return -1;
}

/**
 * Go's encoding/hex invalid-byte message for `byte`, its %#U form. Go does
 * not backslash-escape the quoted character: a quote byte reads
 * U+0027 ''', a backslash U+005C '\', a double quote U+0022 '"'.
 */
function invalidHexByte(byte) {
  const code = `U+${byte.toString(16).toUpperCase().padStart(4, '0')}`;
  const printable = (byte >= 0x20 && byte < 0x7f) || (byte >= 0xa1 && byte !== 0xad);
  return `encoding/hex: invalid byte: ${code}${printable ? ` '${String.fromCodePoint(byte)}'` : ''}`;
}

defineBuiltin('hex.encode', {
  fn: (operands) => utf8Of(stringOperand('hex.encode', operands))
    .map((byte) => HEX[byte >> 4] + HEX[byte & 15])
    .join(''),
});

defineBuiltin('hex.decode', {
  fn: (operands) => {
    const src = utf8Of(stringOperand('hex.decode', operands));
    const out = [];
    for (let i = 0; i + 1 < src.length; i += 2) {
      const hi = hexValue(src[i]);
      if (hi === -1) throw builtinError('hex.decode', invalidHexByte(src[i]));
      const lo = hexValue(src[i + 1]);
      if (lo === -1) throw builtinError('hex.decode', invalidHexByte(src[i + 1]));
      out.push((hi << 4) | lo);
    }
    if (src.length % 2 === 1) {
      // An invalid final byte is named before the odd length, as Go checks it first.
      if (hexValue(src[src.length - 1]) === -1) {
        throw builtinError('hex.decode', invalidHexByte(src[src.length - 1]));
      }
      throw builtinError('hex.decode', 'encoding/hex: odd length hex string');
    }
    return textOf(out);
  },
});
