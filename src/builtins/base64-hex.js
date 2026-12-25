// L070-base64-hex: base64 and base64url encodings and hex of a string's UTF-8 bytes, as Go's encoding/base64 and
// encoding/hex do them: base64url.decode pads an unpadded text first (RFC 7515 Appendix C), hex.decode reports Go's
// invalid-byte and odd-length errors, and decoded bytes that are not UTF-8 read as U+FFFD but encode as they were
// (core/kept-bytes.js).

import { keepBytes, keptBytes } from '../core/kept-bytes.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { STD, URL, decode, encode } from './base64-hex/base64.js';
import { fromBytes, utf8Bytes } from './base64-hex/bytes.js';

const str = (name, x) => operandOf(name, 1, x, 'string');

// The bytes of the string operand `x`.
function bytesOf(bctx, x) {
  const s = str(bctx.name, x);
  return keptBytes(bctx, s) ?? utf8Bytes(s);
}

function textOf(bctx, bytes) {
  const text = fromBytes(bytes);
  keepBytes(bctx, text, bytes);
  return text;
}

function decoded(bctx, text, alphabet) {
  try {
    return textOf(bctx, decode(utf8Bytes(text), alphabet));
  } catch (err) {
    if (err.at === undefined) throw err;
    throw builtinError(bctx.name, err.message);
  }
}

// The base64url `text` with its padding, added when it ends in none, or null when no padding makes it whole.
function padded(text) {
  if (text.endsWith('=')) return text;
  const rest = utf8Bytes(text).length % 4;
  return rest === 1 ? null : text + '='.repeat((4 - rest) % 4);
}

/** The bytes (a Uint8Array) of the base64url `text`, padded or not, or null. */
export function base64UrlDecode(text) {
  const s = padded(text);
  if (s === null) return null;
  try {
    return Uint8Array.from(decode(utf8Bytes(s), URL));
  } catch (err) {
    if (err.at === undefined) throw err;
    return null;
  }
}

function urlDecoded(bctx, text) {
  const s = padded(text);
  if (s === null) throw builtinError(bctx.name, `illegal base64url string: ${text}`);
  return decoded(bctx, s, URL);
}

const HEX = '0123456789abcdef';

function hexDigit(b) {
  const i = HEX.indexOf(String.fromCharCode(b).toLowerCase());
  return b < 128 && i >= 0 ? i : -1;
}

function invalidByte(name, b) {
  const code = `U+${b.toString(16).toUpperCase().padStart(4, '0')}`;
  const printable = b >= 0x20 && b !== 0x7f && !(b >= 0x80 && b < 0xa0) && b !== 0xad;
  return builtinError(name, `encoding/hex: invalid byte: ${code}${printable ? ` '${String.fromCharCode(b)}'` : ''}`);
}

function hexDecode(bctx, text) {
  const { name } = bctx;
  const src = utf8Bytes(text);
  const out = [];
  let j = 1;
  for (; j < src.length; j += 2) {
    const a = hexDigit(src[j - 1]);
    const b = hexDigit(src[j]);
    if (a < 0) throw invalidByte(name, src[j - 1]);
    if (b < 0) throw invalidByte(name, src[j]);
    out.push(a * 16 + b);
  }
  if (src.length % 2 === 1) {
    if (hexDigit(src[j - 1]) < 0) throw invalidByte(name, src[j - 1]);
    throw builtinError(name, 'encoding/hex: odd length hex string');
  }
  return textOf(bctx, out);
}

function isValid([s]) {
  if (typeof s !== 'string') return false;
  try {
    decode(utf8Bytes(s), STD);
    return true;
  } catch {
    return false;
  }
}

defineBuiltin('base64.encode', { fn: ([s], bctx) => encode(bytesOf(bctx, s), STD, true) });
defineBuiltin('base64.decode', { fn: ([s], bctx) => decoded(bctx, str(bctx.name, s), STD) });
defineBuiltin('base64.is_valid', { fn: isValid });
defineBuiltin('base64url.encode', { fn: ([s], bctx) => encode(bytesOf(bctx, s), URL, true) });
defineBuiltin('base64url.encode_no_pad', { fn: ([s], bctx) => encode(bytesOf(bctx, s), URL, false) });
defineBuiltin('base64url.decode', { fn: ([s], bctx) => urlDecoded(bctx, str(bctx.name, s)) });
defineBuiltin('hex.encode', { fn: ([s], bctx) => bytesOf(bctx, s).map((b) => HEX[b >> 4] + HEX[b & 15]).join('') });
defineBuiltin('hex.decode', { fn: ([s], bctx) => hexDecode(bctx, str(bctx.name, s)) });
