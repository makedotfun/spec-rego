// L070-base64-hex: base64.encode, .decode, .is_valid, base64url.encode, .encode_no_pad, .decode, hex.encode,
// .decode (UTF-8 bytes in strings). Its row is in DESIGN.md "Leaves".
//
// Matches OPA v1.23.0 over Go's encoding/base64 and encoding/hex: the standard and URL alphabets, padding
// required by base64.decode and base64url.encode, base64url.decode accepting padded or unpadded text, and
// Go's error messages (`illegal base64 data at input byte <n>`, `encoding/hex: invalid byte: ...`).
// Decoded bytes are read as a Go string: invalid UTF-8 sequences become U+FFFD, as Go's range/json do.

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

const STD = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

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

function cont(b) {
  return b >= 0x80 && b <= 0xbf;
}

function stringOfBytes(bytes) {
  let out = '';
  let i = 0;
  while (i < bytes.length) {
    const b = bytes[i];
    let cp = -1;
    let len = 0;
    if (b < 0x80) { cp = b; len = 1; }
    else if (b >= 0xc2 && b <= 0xdf && i + 1 < bytes.length && cont(bytes[i + 1])) {
      cp = ((b & 0x1f) << 6) | (bytes[i + 1] & 0x3f); len = 2;
    } else if (b >= 0xe0 && b <= 0xef && i + 2 < bytes.length && cont(bytes[i + 1]) && cont(bytes[i + 2])) {
      cp = ((b & 0x0f) << 12) | ((bytes[i + 1] & 0x3f) << 6) | (bytes[i + 2] & 0x3f);
      if (cp >= 0x800 && !(cp >= 0xd800 && cp <= 0xdfff)) len = 3; else cp = -1;
    } else if (b >= 0xf0 && b <= 0xf4 && i + 3 < bytes.length && cont(bytes[i + 1]) && cont(bytes[i + 2]) && cont(bytes[i + 3])) {
      cp = ((b & 0x07) << 18) | ((bytes[i + 1] & 0x3f) << 12) | ((bytes[i + 2] & 0x3f) << 6) | (bytes[i + 3] & 0x3f);
      if (cp >= 0x10000 && cp <= 0x10ffff) len = 4; else cp = -1;
    }
    if (cp < 0) { out += '�'; i += 1; }
    else { out += String.fromCodePoint(cp); i += len; }
  }
  return out;
}

function encode64(bytes, alphabet, pad) {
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

// decode64(text, alphabet): {bytes}, or {error} with the index of the first illegal byte (Go's
// CorruptInputError). Newlines are skipped, as Go's decoder skips them.
function decode64(text, alphabet) {
  const value = new Map([...alphabet].map((ch, i) => [ch, i]));
  const bytes = [];
  let acc = 0;
  let bits = 0;
  let padding = 0;
  let dataChars = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '\n' || ch === '\r') continue;
    if (ch === '=') { padding += 1; continue; }
    if (padding > 0 || !value.has(ch)) return { error: i };
    dataChars += 1;
    acc = (acc << 6) | value.get(ch);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((acc >> bits) & 0xff);
    }
  }
  if ((dataChars + padding) % 4 !== 0) return { error: text.length - ((dataChars + padding) % 4) };
  if (padding > 2) return { error: text.indexOf('=') };
  return { bytes };
}

function decodeOrThrow(name, text, alphabet) {
  const { bytes, error } = decode64(text, alphabet);
  if (error !== undefined) throw builtinError(name, `illegal base64 data at input byte ${error}`);
  return bytes;
}

function textArg(name, args) {
  return operandOf(name, 1, args[0], 'string');
}

function padded(text) {
  const rem = text.replace(/[\r\n]/g, '').length % 4;
  return rem === 0 ? text : text + '='.repeat(4 - rem);
}

defineBuiltin('base64.encode', { fn: (args) => encode64(utf8Bytes(textArg('base64.encode', args)), STD, true) });
defineBuiltin('base64.decode', {
  fn: (args) => stringOfBytes(decodeOrThrow('base64.decode', textArg('base64.decode', args), STD)),
});
defineBuiltin('base64.is_valid', {
  fn: (args) => decode64(textArg('base64.is_valid', args), STD).error === undefined,
});
defineBuiltin('base64url.encode', { fn: (args) => encode64(utf8Bytes(textArg('base64url.encode', args)), URL, true) });
defineBuiltin('base64url.encode_no_pad', {
  fn: (args) => encode64(utf8Bytes(textArg('base64url.encode_no_pad', args)), URL, false),
});
defineBuiltin('base64url.decode', {
  fn: (args) => stringOfBytes(decodeOrThrow('base64url.decode', padded(textArg('base64url.decode', args)), URL)),
});

// base64UrlDecode(text): the bytes of the base64url `text`, padded or not, or null.
export function base64UrlDecode(text) {
  const { bytes, error } = decode64(padded(text), URL);
  return error === undefined ? Uint8Array.from(bytes) : null;
}

const HEX = '0123456789abcdef';

function invalidByte(ch) {
  const cp = ch.codePointAt(0);
  const hex = cp.toString(16).toUpperCase().padStart(4, '0');
  const shown = cp >= 0x20 && cp !== 0x7f ? ` '${ch}'` : '';
  return `encoding/hex: invalid byte: U+${hex}${shown}`;
}

defineBuiltin('hex.encode', {
  fn: (args) => utf8Bytes(textArg('hex.encode', args)).map((b) => HEX[b >> 4] + HEX[b & 15]).join(''),
});
defineBuiltin('hex.decode', {
  fn: (args) => {
    const text = textArg('hex.decode', args);
    const bytes = [];
    for (let i = 0; i + 1 < text.length; i += 2) {
      const hi = HEX.indexOf(text[i].toLowerCase());
      const lo = HEX.indexOf(text[i + 1].toLowerCase());
      if (hi < 0) throw builtinError('hex.decode', invalidByte(text[i]));
      if (lo < 0) throw builtinError('hex.decode', invalidByte(text[i + 1]));
      bytes.push((hi << 4) | lo);
    }
    if (text.length % 2 !== 0) {
      const last = text[text.length - 1];
      if (HEX.indexOf(last.toLowerCase()) < 0) throw builtinError('hex.decode', invalidByte(last));
      throw builtinError('hex.decode', 'encoding/hex: odd length hex string');
    }
    return stringOfBytes(bytes);
  },
});
