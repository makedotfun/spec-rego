// L070-base64-hex: base64.encode, .decode, .is_valid, base64url.encode, .encode_no_pad,
// .decode, hex.encode, .decode (UTF-8 bytes in strings). Its row is in DESIGN.md "Leaves".
//
// OPA's v1/topdown/encoding.go (builtinBase64*, builtinHex*), copyright The OPA Authors, Apache
// License 2.0 (NOTICE.md), with Go's encoding/base64 and encoding/hex. Strings are handled as
// their UTF-8 bytes; decoded bytes become a string, an invalid byte U+FFFD. base64.decode reads
// Go's standard padded encoding (ignoring CR and LF), base64url.decode pads an unpadded input
// whose byte length is 2 or 3 modulo 4 (length 1 modulo 4 is "illegal base64url string"), and an
// error inside decoding is "illegal base64 data at input byte N". hex.decode reads hex pairs and
// reports a bad byte as Go's U+XXXX quoted rune.

import { builtinError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isString } from '../core/value.js';
import {
  STD_ALPHABET,
  URL_ALPHABET,
  base64UrlBytes,
  decodeBase64,
  decodeUtf8,
  encodeBase64,
  encodeUtf8,
} from './base64-hex/bytes.js';

const HEX = '0123456789abcdef';
const PRINTABLE = /^[\p{L}\p{M}\p{N}\p{P}\p{S} ]$/u;
const HIGH = '0123456789ABCDEF';

function stringArg(name, value) {
  if (!isString(value)) throw operandTypeError(name, 1, value, 'string');
  return value;
}

function hexValue(c) {
  if (c >= 0x30 && c <= 0x39) return c - 0x30;
  if (c >= 0x61 && c <= 0x66) return c - 0x61 + 10;
  if (c >= 0x41 && c <= 0x46) return c - 0x41 + 10;
  return -1;
}

function fmtUnicode(byte) {
  const digits = HIGH[(byte >> 12) & 15] + HIGH[(byte >> 8) & 15] + HIGH[(byte >> 4) & 15] + HIGH[byte & 15];
  const ch = String.fromCharCode(byte);
  const print = byte === 0x20 || (byte > 0x20 && byte < 0x7f) || (byte >= 0x80 && PRINTABLE.test(ch));
  return print ? `U+${digits} '${ch}'` : `U+${digits}`;
}

function decodeString(name, bytes, alphabet, prePad) {
  let input = bytes;
  if (prePad) {
    const last = input[input.length - 1];
    if (last !== 61) {
      const mod = input.length % 4;
      if (mod === 2) input = [...input, 61, 61];
      else if (mod === 3) input = [...input, 61];
      else if (mod !== 0) return { custom: true };
    }
  }
  const r = decodeBase64(input, alphabet);
  if (r.error >= 0) throw builtinError(name, `illegal base64 data at input byte ${r.error}`);
  return { bytes: r.bytes };
}

/** base64UrlDecode(text): the bytes of the base64url `text`, padded or not, or null. */
export function base64UrlDecode(text) {
  return base64UrlBytes(text);
}

defineBuiltin('base64.encode', {
  fn: ([value]) => encodeBase64(encodeUtf8(stringArg('base64.encode', value)), STD_ALPHABET, true),
});
defineBuiltin('base64.decode', {
  fn: ([value]) => {
    const name = 'base64.decode';
    const r = decodeString(name, encodeUtf8(stringArg(name, value)), STD_ALPHABET, false);
    return decodeUtf8(r.bytes);
  },
});
defineBuiltin('base64.is_valid', {
  fn: ([value]) => {
    if (!isString(value)) return false;
    return decodeBase64(encodeUtf8(value), STD_ALPHABET).error === undefined;
  },
});
defineBuiltin('base64url.encode', {
  fn: ([value]) => encodeBase64(encodeUtf8(stringArg('base64url.encode', value)), URL_ALPHABET, true),
});
defineBuiltin('base64url.encode_no_pad', {
  fn: ([value]) => encodeBase64(encodeUtf8(stringArg('base64url.encode_no_pad', value)), URL_ALPHABET, false),
});
defineBuiltin('base64url.decode', {
  fn: ([value]) => {
    const name = 'base64url.decode';
    const text = stringArg(name, value);
    const r = decodeString(name, encodeUtf8(text), URL_ALPHABET, true);
    if (r.custom) throw builtinError(name, `illegal base64url string: ${text}`);
    return decodeUtf8(r.bytes);
  },
});
defineBuiltin('hex.encode', {
  fn: ([value]) => {
    const bytes = encodeUtf8(stringArg('hex.encode', value));
    let out = '';
    for (const b of bytes) out += HEX[b >> 4] + HEX[b & 15];
    return out;
  },
});
defineBuiltin('hex.decode', {
  fn: ([value]) => {
    const name = 'hex.decode';
    const bytes = encodeUtf8(stringArg(name, value));
    const out = [];
    let j = 0;
    for (; j < bytes.length - 1; j += 2) {
      const a = hexValue(bytes[j]);
      if (a < 0) throw builtinError(name, `encoding/hex: invalid byte: ${fmtUnicode(bytes[j])}`);
      const b = hexValue(bytes[j + 1]);
      if (b < 0) throw builtinError(name, `encoding/hex: invalid byte: ${fmtUnicode(bytes[j + 1])}`);
      out.push((a << 4) | b);
    }
    if (bytes.length % 2 === 1) {
      if (hexValue(bytes[j]) < 0) throw builtinError(name, `encoding/hex: invalid byte: ${fmtUnicode(bytes[j])}`);
      throw builtinError(name, 'encoding/hex: odd length hex string');
    }
    return decodeUtf8(out);
  },
});
