// L070-base64-hex: base64.encode, .decode, .is_valid, base64url.encode, .encode_no_pad, .decode, hex.encode,
// .decode (UTF-8 bytes in strings). Its row is in DESIGN.md "Leaves".
//
// OPA's topdown/encoding.go is a thin skin over Go's encoding/base64 and encoding/hex, so these are those
// packages' semantics written out: a string's bytes are its UTF-8; the padded encodings (StdEncoding,
// URLEncoding) require their padding when decoding and the raw one (RawURLEncoding) refuses it, both ignoring
// CR and LF anywhere and neither checking that the trailing pad bits are zero; base64url.decode tries the padded
// encoding first and the raw one second, and reports the raw one's error when both refuse; base64.is_valid is
// whether StdEncoding decodes the string. A decoding failure is Go's CorruptInputError in OPA's words,
// `illegal base64 data at input byte N`, N a byte offset into the UTF-8 of the input. Hex decoding is Go's
// hex.DecodeString, errors and all (`encoding/hex: invalid byte: U+0067 'g'`, `encoding/hex: odd length hex
// string`).
//
// Decoded bytes become a string the way Go's own reading of them does (DESIGN.md "Values": a string is
// well-formed): each valid UTF-8 sequence is its code point and every other byte is one U+FFFD, advancing one
// byte, as Go's utf8.DecodeRune steps over a string of raw bytes and as its JSON writer prints one. The raw
// bytes themselves are not kept, so re-encoding a string that held invalid UTF-8 encodes the U+FFFDs, where Go
// would encode the original bytes.

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

const STD_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const URL_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const HEX_DIGITS = '0123456789abcdef';
const PRINTABLE = /^[\p{L}\p{M}\p{N}\p{P}\p{S}]$/u;
const REPLACEMENT = 0xfffd;

// The UTF-8 bytes of `s`. A lone surrogate, which no value here holds, encodes as U+FFFD, as Go encodes
// RuneError for one.
function utf8Bytes(s) {
  const bytes = [];
  for (const ch of s) {
    let cp = ch.codePointAt(0);
    if (cp >= 0xd800 && cp <= 0xdfff) cp = REPLACEMENT;
    if (cp < 0x80) bytes.push(cp);
    else if (cp < 0x800) bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    else {
      bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    }
  }
  return bytes;
}

// The second byte's accepted range and the sequence length for a lead byte, Go utf8's acceptRanges (which refuse
// overlong forms, surrogates and values past U+10FFFF), or null for a byte that leads no sequence.
function acceptRange(b) {
  if (b >= 0xc2 && b <= 0xdf) return [0x80, 0xbf, 2];
  if (b === 0xe0) return [0xa0, 0xbf, 3];
  if (b >= 0xe1 && b <= 0xec) return [0x80, 0xbf, 3];
  if (b === 0xed) return [0x80, 0x9f, 3];
  if (b >= 0xee && b <= 0xef) return [0x80, 0xbf, 3];
  if (b === 0xf0) return [0x90, 0xbf, 4];
  if (b >= 0xf1 && b <= 0xf3) return [0x80, 0xbf, 4];
  if (b === 0xf4) return [0x80, 0x8f, 4];
  return null;
}

// Go utf8.DecodeRune at bytes[i]: [code point, bytes stepped over]. An invalid or truncated sequence is
// [U+FFFD, 1], so each of its bytes is read again on its own.
function decodeRune(bytes, i) {
  const b = bytes[i];
  if (b < 0x80) return [b, 1];
  const accept = acceptRange(b);
  if (accept === null || i + accept[2] > bytes.length) return [REPLACEMENT, 1];
  const second = bytes[i + 1];
  if (second < accept[0] || second > accept[1]) return [REPLACEMENT, 1];
  let cp = ((b & (0x7f >> accept[2])) << 6) | (second & 0x3f);
  for (let k = 2; k < accept[2]; k += 1) {
    const cont = bytes[i + k];
    if (cont < 0x80 || cont > 0xbf) return [REPLACEMENT, 1];
    cp = (cp << 6) | (cont & 0x3f);
  }
  return [cp, accept[2]];
}

// The string Go reads in `bytes`: valid UTF-8 sequences as their code points, every other byte a U+FFFD.
function stringOfBytes(bytes) {
  const parts = [];
  for (let i = 0; i < bytes.length;) {
    const [cp, size] = decodeRune(bytes, i);
    parts.push(String.fromCodePoint(cp));
    i += size;
  }
  return parts.join('');
}

// Go's EncodeToString of `bytes` in `alphabet`, with `=` padding unless `pad` is false.
function encode64(bytes, alphabet, pad) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const rest = bytes.length - i;
    const val = (bytes[i] << 16) | ((rest > 1 ? bytes[i + 1] : 0) << 8) | (rest > 2 ? bytes[i + 2] : 0);
    out += alphabet[val >> 18] + alphabet[(val >> 12) & 0x3f];
    out += rest > 1 ? alphabet[(val >> 6) & 0x3f] : pad ? '=' : '';
    out += rest > 2 ? alphabet[val & 0x3f] : pad ? '=' : '';
  }
  return out;
}

// A byte's 6-bit value in `alphabet`, or -1: Go's decodeMap.
function tableOf(alphabet) {
  const table = new Array(256).fill(-1);
  for (let i = 0; i < alphabet.length; i += 1) table[alphabet.charCodeAt(i)] = i;
  return table;
}

const STD_TABLE = tableOf(STD_ALPHABET);
const URL_TABLE = tableOf(URL_ALPHABET);
const isNewline = (b) => b === 0x0a || b === 0x0d;

// Go's decodeQuantum: the quantum of up to four digits at src[si], its bytes pushed onto `out`. Answers {si}, the
// index past what it read, or {error}, Go's CorruptInputError offset. `padded` is the encoding's padChar being
// `=` rather than NoPadding: a padded encoding refuses a final quantum short of its padding, a raw one refuses
// `=` itself.
function decodeQuantum(src, si, table, padded, out) {
  const dbuf = [0, 0, 0, 0];
  let dlen = 4;
  let error;
  for (let j = 0; j < 4; j += 1) {
    if (si === src.length) {
      if (j === 0) return { si };
      if (j === 1 || padded) return { error: si - j };
      dlen = j;
      break;
    }
    const b = src[si];
    si += 1;
    const digit = table[b];
    if (digit !== -1) {
      dbuf[j] = digit;
      continue;
    }
    if (isNewline(b)) {
      j -= 1;
      continue;
    }
    if (!padded || b !== 0x3d) return { error: si - 1 };
    // Padding: two digits take `==`, three take `=`, and nothing but newlines may follow.
    if (j < 2) return { error: si - 1 };
    if (j === 2) {
      while (si < src.length && isNewline(src[si])) si += 1;
      if (si === src.length) return { error: src.length };
      if (src[si] !== 0x3d) return { error: si - 1 };
      si += 1;
    }
    while (si < src.length && isNewline(src[si])) si += 1;
    if (si < src.length) error = si;
    dlen = j;
    break;
  }
  const val = (dbuf[0] << 18) | (dbuf[1] << 12) | (dbuf[2] << 6) | dbuf[3];
  out.push((val >> 16) & 0xff);
  if (dlen > 2) out.push((val >> 8) & 0xff);
  if (dlen > 3) out.push(val & 0xff);
  return error === undefined ? { si } : { error };
}

// Go's DecodeString of the base64 text `s`: {bytes}, or {error} with the CorruptInputError offset.
function decode64(s, table, padded) {
  const src = utf8Bytes(s);
  const bytes = [];
  let si = 0;
  while (si < src.length) {
    const step = decodeQuantum(src, si, table, padded, bytes);
    if (step.error !== undefined) return step;
    si = step.si;
  }
  return { bytes };
}

// base64url's decode, padded or not: the padded encoding first, the raw one second, its error the one reported.
function decodeUrl(s) {
  const padded = decode64(s, URL_TABLE, true);
  return padded.error === undefined ? padded : decode64(s, URL_TABLE, false);
}

const stringArg = (name, args) => operandOf(name, 1, args[0], 'string');

function encoder(name, alphabet, pad) {
  return (args) => encode64(utf8Bytes(stringArg(name, args)), alphabet, pad);
}

function decoder(name, decode) {
  return (args) => {
    const { bytes, error } = decode(stringArg(name, args));
    if (error !== undefined) throw builtinError(name, `illegal base64 data at input byte ${error}`);
    return stringOfBytes(bytes);
  };
}

defineBuiltin('base64.encode', { fn: encoder('base64.encode', STD_ALPHABET, true) });
defineBuiltin('base64.decode', { fn: decoder('base64.decode', (s) => decode64(s, STD_TABLE, true)) });
defineBuiltin('base64.is_valid', {
  fn: (args) => decode64(stringArg('base64.is_valid', args), STD_TABLE, true).error === undefined,
});
defineBuiltin('base64url.encode', { fn: encoder('base64url.encode', URL_ALPHABET, true) });
defineBuiltin('base64url.encode_no_pad', { fn: encoder('base64url.encode_no_pad', URL_ALPHABET, false) });
defineBuiltin('base64url.decode', { fn: decoder('base64url.decode', decodeUrl) });
defineBuiltin('hex.encode', {
  fn: (args) => utf8Bytes(stringArg('hex.encode', args)).map((b) => HEX_DIGITS[b >> 4] + HEX_DIGITS[b & 0x0f]).join(''),
});

// Go's %#U of a byte, as hex's InvalidByteError writes it: `U+0067 'g'`, the quoted character only when Go's
// unicode.IsPrint holds of it (a letter, mark, number, punctuation or symbol, or the ASCII space).
function byteText(b) {
  const head = `U+${b.toString(16).toUpperCase().padStart(4, '0')}`;
  const ch = String.fromCodePoint(b);
  if (b !== 0x20 && !PRINTABLE.test(ch)) return head;
  const quoted = ch === "'" ? "\\'" : ch === '\\' ? '\\\\' : ch;
  return `${head} '${quoted}'`;
}

// A hex digit's value, either case, or -1.
function hexValue(b) {
  if (b >= 0x30 && b <= 0x39) return b - 0x30;
  if (b >= 0x61 && b <= 0x66) return b - 0x61 + 10;
  if (b >= 0x41 && b <= 0x46) return b - 0x41 + 10;
  return -1;
}

defineBuiltin('hex.decode', {
  fn: (args) => {
    const src = utf8Bytes(stringArg('hex.decode', args));
    const invalid = (b) => builtinError('hex.decode', `encoding/hex: invalid byte: ${byteText(b)}`);
    const bytes = [];
    let j = 0;
    for (; j < src.length - 1; j += 2) {
      const hi = hexValue(src[j]);
      if (hi === -1) throw invalid(src[j]);
      const lo = hexValue(src[j + 1]);
      if (lo === -1) throw invalid(src[j + 1]);
      bytes.push((hi << 4) | lo);
    }
    if (src.length % 2 === 1) {
      // Go checks the last byte before reporting the length: an invalid byte is the earlier problem.
      if (hexValue(src[j]) === -1) throw invalid(src[j]);
      throw builtinError('hex.decode', 'encoding/hex: odd length hex string');
    }
    return stringOfBytes(bytes);
  },
});

/** base64UrlDecode(text): the bytes (a Uint8Array) of the base64url `text`, padded or not, or null. */
export function base64UrlDecode(text) {
  if (typeof text !== 'string') return null;
  const { bytes, error } = decodeUrl(text);
  return error === undefined ? new Uint8Array(bytes) : null;
}
