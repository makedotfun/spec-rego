// L070-base64-hex: base64.encode, .decode, .is_valid, base64url.encode, .encode_no_pad,
// .decode, hex.encode, .decode (UTF-8 bytes in strings). Semantics are OPA v1.23.0's, which is
// Go's encoding/base64 and encoding/hex over the string's UTF-8 bytes: base64 is the standard
// alphabet with padding, base64url the URL alphabet with padding (encode_no_pad without), and
// base64url.decode takes either, padded or not. Decoding ignores CR and LF anywhere, as Go's
// does, and a decoded byte string read as text shows invalid UTF-8 as U+FFFD (count() of the
// public example's decode is 30 for that reason). A bad text is the eval_builtin_error with Go's
// message: `illegal base64 data at input byte N`, `encoding/hex: invalid byte: U+0067 'g'` or
// `encoding/hex: odd length hex string`. base64.is_valid is whether the standard decoder takes
// the string (padding required, so an unpadded text of invalid length is false).

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8');
const STD = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

function encodeBytes(bytes, alphabet, pad) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += alphabet[a >> 2] + alphabet[((a & 3) << 4) | (b >> 4)];
    if (i + 1 < bytes.length) out += alphabet[((b & 15) << 2) | (c >> 6)];
    else if (pad) out += '=';
    if (i + 2 < bytes.length) out += alphabet[c & 63];
    else if (pad) out += '=';
  }
  return out;
}

// Go's decoder for `alphabet`, padded or raw: {bytes} or {errorAt} (the input byte of Go's
// CorruptInputError, counting CR/LF as written). Padding, when required, must complete the last
// quantum exactly; raw takes a final 2- or 3-character quantum and no padding at all.
function decodeText(text, alphabet, padded) {
  const value = new Map([...alphabet].map((ch, i) => [ch, i]));
  const chars = []; // [value, index] of each significant character; -1 for '='
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '\r' || ch === '\n') continue;
    if (ch === '=' && padded) chars.push([-1, i]);
    else if (value.has(ch)) chars.push([value.get(ch), i]);
    else return { errorAt: i };
  }
  const pads = chars.findIndex(([v]) => v === -1);
  const body = pads < 0 ? chars : chars.slice(0, pads);
  if (pads >= 0) {
    const padCount = chars.length - pads;
    // '=' only as the last one or two characters, completing a quantum of 3 or 2.
    if (padCount > 2 || chars.slice(pads).some(([v]) => v !== -1)
      || chars.length % 4 !== 0 || body.length % 4 !== 4 - padCount) {
      return { errorAt: chars[pads][1] };
    }
  } else if (padded && chars.length % 4 !== 0) {
    // A final short quantum without its padding: Go blames the quantum's first byte.
    return { errorAt: chars[chars.length - (chars.length % 4)][1] };
  } else if (!padded && chars.length % 4 === 1) {
    return { errorAt: chars[chars.length - 1][1] };
  }
  const bytes = [];
  for (let i = 0; i < body.length; i += 4) {
    const q = body.slice(i, i + 4).map(([v]) => v);
    bytes.push((q[0] << 2) | (q[1] >> 4));
    if (q.length > 2) bytes.push(((q[1] & 15) << 4) | (q[2] >> 2));
    if (q.length > 3) bytes.push(((q[2] & 3) << 6) | q[3]);
  }
  return { bytes: new Uint8Array(bytes) };
}

function decodeOrThrow(name, text, alphabet, padded) {
  const r = decodeText(text, alphabet, padded);
  if (r.bytes === undefined) {
    throw builtinError(name, `illegal base64 data at input byte ${r.errorAt}`);
  }
  return decoder.decode(r.bytes);
}

/** base64UrlDecode(text): the bytes of the base64url `text`, padded or not, or null. */
export function base64UrlDecode(text) {
  const padded = decodeText(text, URL, true);
  if (padded.bytes !== undefined) return padded.bytes;
  const raw = decodeText(text, URL, false);
  return raw.bytes ?? null;
}

function base64UrlDecodeText(text) {
  const padded = decodeText(text, URL, true);
  if (padded.bytes !== undefined) return decoder.decode(padded.bytes);
  const raw = decodeText(text, URL, false);
  if (raw.bytes !== undefined) return decoder.decode(raw.bytes);
  throw builtinError('base64url.decode', `illegal base64 data at input byte ${raw.errorAt}`);
}

function hexEncode(text) {
  return [...encoder.encode(text)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function hexValue(byte) {
  if (byte >= 0x30 && byte <= 0x39) return byte - 0x30;
  if (byte >= 0x61 && byte <= 0x66) return byte - 0x61 + 10;
  if (byte >= 0x41 && byte <= 0x46) return byte - 0x41 + 10;
  return -1;
}

// Go's %#U of a byte: `U+0067 'g'`, the quoted character only when it is printable.
function goByte(byte) {
  const hex = byte.toString(16).toUpperCase().padStart(4, '0');
  const printable = byte >= 0x20 && byte !== 0x7f;
  return printable ? `U+${hex} '${String.fromCharCode(byte)}'` : `U+${hex}`;
}

function hexDecode(text) {
  const src = encoder.encode(text);
  const bytes = [];
  for (let i = 0; i + 1 < src.length; i += 2) {
    const hi = hexValue(src[i]);
    if (hi < 0) throw builtinError('hex.decode', `encoding/hex: invalid byte: ${goByte(src[i])}`);
    const lo = hexValue(src[i + 1]);
    if (lo < 0) {
      throw builtinError('hex.decode', `encoding/hex: invalid byte: ${goByte(src[i + 1])}`);
    }
    bytes.push(hi * 16 + lo);
  }
  if (src.length % 2 === 1) {
    const last = src[src.length - 1];
    if (hexValue(last) < 0) {
      throw builtinError('hex.decode', `encoding/hex: invalid byte: ${goByte(last)}`);
    }
    throw builtinError('hex.decode', 'encoding/hex: odd length hex string');
  }
  return decoder.decode(new Uint8Array(bytes));
}

const stringArg = (name, x) => operandOf(name, 1, x, 'string');

defineBuiltin('base64.encode', {
  fn: ([x]) => encodeBytes(encoder.encode(stringArg('base64.encode', x)), STD, true),
});
defineBuiltin('base64.decode', {
  fn: ([x]) => decodeOrThrow('base64.decode', stringArg('base64.decode', x), STD, true),
});
defineBuiltin('base64.is_valid', {
  fn: ([x]) => decodeText(stringArg('base64.is_valid', x), STD, true).bytes !== undefined,
});
defineBuiltin('base64url.encode', {
  fn: ([x]) => encodeBytes(encoder.encode(stringArg('base64url.encode', x)), URL, true),
});
defineBuiltin('base64url.encode_no_pad', {
  fn: ([x]) => encodeBytes(encoder.encode(stringArg('base64url.encode_no_pad', x)), URL, false),
});
defineBuiltin('base64url.decode', {
  fn: ([x]) => base64UrlDecodeText(stringArg('base64url.decode', x)),
});
defineBuiltin('hex.encode', { fn: ([x]) => hexEncode(stringArg('hex.encode', x)) });
defineBuiltin('hex.decode', { fn: ([x]) => hexDecode(stringArg('hex.decode', x)) });
