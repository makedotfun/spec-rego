// L070-base64-hex: base64.encode, .decode, .is_valid, base64url.encode, .encode_no_pad, .decode, hex.encode,
// .decode (UTF-8 bytes in strings). Its row is in DESIGN.md "Leaves".
//
// Go's encoding/base64 and encoding/hex over the string's UTF-8 bytes, as OPA's builtins use them: the
// standard alphabet with padding for base64.*, the URL alphabet for base64url.* (encode padded,
// encode_no_pad raw, decode accepting either), lowercase hex. Decoding answers a string of the decoded
// bytes read as UTF-8 the Go way: each byte that is not part of a valid encoding becomes U+FFFD. A decode
// failure is eval_builtin_error with Go's message (`illegal base64 data at input byte <n>`,
// `encoding/hex: invalid byte: U+0067 'g'`, `encoding/hex: odd length hex string`). base64.is_valid is
// whether the standard decoder accepts the text (padding required, line breaks ignored as Go ignores them).

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

// The UTF-8 bytes of `s`. Rego strings are well-formed, so every code point encodes cleanly.
function utf8Bytes(s) {
  const bytes = [];
  for (const ch of s) {
    const cp = ch.codePointAt(0);
    if (cp < 0x80) bytes.push(cp);
    else if (cp < 0x800) bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    else {
      bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    }
  }
  return bytes;
}

// The string of `bytes` read as UTF-8, Go's way: a byte that cannot start or continue a valid encoding
// (overlong forms and surrogates included) becomes one U+FFFD and decoding resumes at the next byte.
function utf8String(bytes) {
  let out = '';
  let i = 0;
  while (i < bytes.length) {
    const b = bytes[i];
    if (b < 0x80) {
      out += String.fromCodePoint(b);
      i += 1;
      continue;
    }
    const size = b >= 0xc2 && b <= 0xdf ? 2 : b >= 0xe0 && b <= 0xef ? 3 : b >= 0xf0 && b <= 0xf4 ? 4 : 0;
    let cp = size === 0 ? -1 : b & (0x7f >> size);
    for (let j = 1; cp >= 0 && j < size; j += 1) {
      const c = bytes[i + j];
      if (c === undefined || c < 0x80 || c > 0xbf) cp = -1;
      else cp = (cp << 6) | (c & 0x3f);
    }
    const min = size === 2 ? 0x80 : size === 3 ? 0x800 : 0x10000;
    if (cp < min || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
      out += '�';
      i += 1;
    } else {
      out += String.fromCodePoint(cp);
      i += size;
    }
  }
  return out;
}

const STD = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

function encode64(bytes, alphabet, pad) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const [a, b, c] = [bytes[i], bytes[i + 1], bytes[i + 2]];
    out += alphabet[a >> 2] + alphabet[((a & 3) << 4) | ((b ?? 0) >> 4)];
    out += b === undefined ? (pad ? '=' : '') : alphabet[((b & 15) << 2) | ((c ?? 0) >> 6)];
    out += c === undefined ? (pad ? '=' : '') : alphabet[c & 63];
  }
  return out;
}

// The bytes of the base64 `text` in `alphabet`, or {error: <input byte index>} as Go's decoder reports it.
// With `pad`, padding must be present and correct; without, it must be absent. Line breaks are ignored.
function decode64(text, alphabet, pad) {
  const values = new Map([...alphabet].map((ch, i) => [ch, i]));
  const clean = [];
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] !== '\r' && text[i] !== '\n') clean.push([text[i], i]);
  }
  const fail = (at) => ({ error: at === undefined ? text.length : clean[at][1] });
  let end = clean.length;
  let padding = 0;
  while (end > 0 && clean[end - 1][0] === '=') {
    end -= 1;
    padding += 1;
  }
  if (pad ? padding > 2 || clean.length % 4 !== 0 : padding > 0 || end % 4 === 1) {
    // Go reports the first byte it cannot use: a stray pad, or the start of the short final group.
    if (padding > 0 && !pad) return fail(end);
    if (clean.length % 4 === 1 && padding === 0) return fail(clean.length - 1);
    return fail(Math.max(0, clean.length - (clean.length % 4 === 0 ? 4 : clean.length % 4)));
  }
  const bytes = [];
  let acc = 0;
  let bits = 0;
  for (let i = 0; i < end; i += 1) {
    const v = values.get(clean[i][0]);
    if (v === undefined) return fail(i);
    acc = (acc << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((acc >> bits) & 0xff);
    }
  }
  return { bytes };
}

function decodeOrThrow(name, text, alphabet, pad) {
  const r = decode64(text, alphabet, pad);
  if (r.error !== undefined) throw builtinError(name, `illegal base64 data at input byte ${r.error}`);
  return utf8String(r.bytes);
}

const stringArg = (name, v) => operandOf(name, 1, v, 'string');

defineBuiltin('base64.encode', { fn: ([v]) => encode64(utf8Bytes(stringArg('base64.encode', v)), STD, true) });
defineBuiltin('base64.decode', { fn: ([v]) => decodeOrThrow('base64.decode', stringArg('base64.decode', v), STD, true) });
defineBuiltin('base64.is_valid', {
  fn: ([v]) => decode64(stringArg('base64.is_valid', v), STD, true).error === undefined,
});
defineBuiltin('base64url.encode', {
  fn: ([v]) => encode64(utf8Bytes(stringArg('base64url.encode', v)), URL, true),
});
defineBuiltin('base64url.encode_no_pad', {
  fn: ([v]) => encode64(utf8Bytes(stringArg('base64url.encode_no_pad', v)), URL, false),
});
defineBuiltin('base64url.decode', {
  fn: ([v]) => {
    const text = stringArg('base64url.decode', v);
    const bytes = base64UrlDecode(text);
    if (bytes === null) {
      const r = decode64(text, URL, text.includes('='));
      throw builtinError('base64url.decode', `illegal base64 data at input byte ${r.error ?? 0}`);
    }
    return utf8String([...bytes]);
  },
});

// base64UrlDecode(text): the bytes of the base64url `text`, padded or not, or null.
export function base64UrlDecode(text) {
  const r = decode64(text, URL, text.includes('='));
  return r.error === undefined ? new Uint8Array(r.bytes) : null;
}

const HEX = '0123456789abcdef';

defineBuiltin('hex.encode', {
  fn: ([v]) => utf8Bytes(stringArg('hex.encode', v)).map((b) => HEX[b >> 4] + HEX[b & 15]).join(''),
});

defineBuiltin('hex.decode', {
  fn: ([v]) => {
    const text = stringArg('hex.decode', v);
    const bytes = [];
    for (let i = 0; i < text.length; i += 2) {
      const pair = text.slice(i, i + 2);
      const bad = [...pair].find((ch) => !HEX.includes(ch.toLowerCase()));
      if (bad !== undefined) {
        const cp = bad.codePointAt(0).toString(16).toUpperCase().padStart(4, '0');
        throw builtinError('hex.decode', `encoding/hex: invalid byte: U+${cp} '${bad}'`);
      }
      if (pair.length < 2) throw builtinError('hex.decode', 'encoding/hex: odd length hex string');
      bytes.push(parseInt(pair, 16));
    }
    return utf8String(bytes);
  },
});
