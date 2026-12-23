// L070-base64-hex: base64.encode, .decode, .is_valid, base64url.encode, .encode_no_pad, .decode, hex.encode,
// .decode (UTF-8 bytes in strings). Its row is in DESIGN.md "Leaves".
//
// OPA's are Go's encoding/base64 and encoding/hex over the string's UTF-8 bytes: base64 is StdEncoding,
// base64url.encode is URLEncoding and .encode_no_pad is RawURLEncoding. base64url.decode is OPA's own: text
// not ending in '=' is padded by its byte length modulo four (2: '==', 3: '=', 1: an `illegal base64url
// string: <text>` error), then URLEncoding decodes it. A decoder skips \r and \n and nothing else; bad data
// is Go's `illegal base64 data at input byte <n>` with Go decodeQuantum's offsets (an incomplete final
// quantum fails at len-j, a lone '=' after two symbols at the end or just before the byte that is no second
// '='). base64.is_valid is whether StdEncoding decodes the operand, and false for a non-string operand.
// Decoded bytes read back as text the Go way: each byte
// that starts no well-formed UTF-8 sequence is one U+FFFD (DESIGN.md "Values": a string is well-formed).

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

// The bytes of padded base64 `text` over `alphabet`, or {error: <byte offset>}, following Go's decodeQuantum
// quantum by quantum: \r and \n are skipped anywhere, an unknown byte or a misplaced '=' fails at itself, a
// two-symbol quantum's first '=' wants a second (missing at the end fails at len(src), another byte there
// fails just before it), trailing data after the closing padding fails at its first byte, and an incomplete
// final quantum fails at len(src) - its symbol count.
// `si` in `src` past any \r and \n.
function skipNewlines(src, si) {
  let i = si;
  while (i < src.length && (src[i] === 0x0d || src[i] === 0x0a)) i += 1;
  return i;
}

function decode64(text, alphabet) {
  const src = utf8Of(text);
  const value = new Map([...alphabet].map((ch, i) => [ch.charCodeAt(0), i]));
  const out = [];
  let si = 0;
  for (;;) {
    const quantum = [];
    let closed = false;
    for (let j = 0; j < 4; j += 1) {
      if (si === src.length) {
        if (j === 0) return { bytes: out };
        return { error: si - j };
      }
      const byte = src[si];
      si += 1;
      if (value.has(byte)) {
        quantum.push(value.get(byte));
      } else if (byte === 0x0d || byte === 0x0a) {
        j -= 1;
      } else if (byte !== 0x3d || j < 2) {
        return { error: si - 1 };
      } else {
        if (j === 2) {
          si = skipNewlines(src, si);
          if (si === src.length) return { error: src.length };
          if (src[si] !== 0x3d) return { error: si - 1 };
          si += 1;
        }
        si = skipNewlines(src, si);
        out.push(...quantumBytes(quantum));
        if (si < src.length) return { error: si };
        closed = true;
        break;
      }
    }
    if (closed) return { bytes: out };
    out.push(...quantumBytes(quantum));
  }
}

// OPA's base64url decoding of `text`: {bytes}, or {message} for its builtin error. Text not ending in '=' is
// padded by byte length modulo four first, so a trailing newline (or any length 1 mod 4) is its own error and
// newlines inside unpadded text make the padded form short.
function decodeUrl(text) {
  let s = text;
  if (!s.endsWith('=')) {
    const rest = utf8Of(s).length % 4;
    if (rest === 1) return { message: `illegal base64url string: ${text}` };
    if (rest === 2) s += '==';
    if (rest === 3) s += '=';
  }
  const decoded = decode64(s, URL);
  if (decoded.bytes === undefined) return { message: `illegal base64 data at input byte ${decoded.error}` };
  return decoded;
}

const illegal = (name, offset) => builtinError(name, `illegal base64 data at input byte ${offset}`);

// The string operand of the one-argument builtin `name`.
const operand = (name, args) => operandOf(name, 1, args[0], 'string');

/** The bytes of the base64url `text`, padded or not, or null. */
export function base64UrlDecode(text) {
  const decoded = decodeUrl(text);
  return decoded.bytes === undefined ? null : Uint8Array.from(decoded.bytes);
}

defineBuiltin('base64.encode', { fn: (args) => encode64(utf8Of(operand('base64.encode', args)), STD, true) });

defineBuiltin('base64.decode', {
  fn: (args) => {
    const decoded = decode64(operand('base64.decode', args), STD);
    if (decoded.bytes === undefined) throw illegal('base64.decode', decoded.error);
    return textOfBytes(decoded.bytes);
  },
});

defineBuiltin('base64.is_valid', {
  fn: (args) => typeof args[0] === 'string' && decode64(args[0], STD).bytes !== undefined,
});

defineBuiltin('base64url.encode', { fn: (args) => encode64(utf8Of(operand('base64url.encode', args)), URL, true) });

defineBuiltin('base64url.encode_no_pad', {
  fn: (args) => encode64(utf8Of(operand('base64url.encode_no_pad', args)), URL, false),
});

defineBuiltin('base64url.decode', {
  fn: (args) => {
    const decoded = decodeUrl(operand('base64url.decode', args));
    if (decoded.bytes === undefined) throw builtinError('base64url.decode', decoded.message);
    return textOfBytes(decoded.bytes);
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

// Go's `invalid byte: %#U` for a byte: its U+ form, with the character quoted when Go prints it (printable
// ASCII, or a Latin-1 letter or symbol: 0xa1 and up but the soft hyphen 0xad).
function invalidByte(byte) {
  const form = `U+${byte.toString(16).toUpperCase().padStart(4, '0')}`;
  if (!((byte >= 0x20 && byte <= 0x7e) || (byte >= 0xa1 && byte !== 0xad))) return form;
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
    if (src.length % 2 === 1) {
      const last = src[src.length - 1];
      if (hexValue(last) < 0) {
        throw builtinError('hex.decode', `encoding/hex: invalid byte: ${invalidByte(last)}`);
      }
      throw builtinError('hex.decode', 'encoding/hex: odd length hex string');
    }
    return textOfBytes(out);
  },
});
