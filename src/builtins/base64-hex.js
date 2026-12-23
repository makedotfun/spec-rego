// L070-base64-hex: base64.encode, .decode, .is_valid, base64url.encode, .encode_no_pad, .decode, hex.encode, .decode
// (UTF-8 bytes in strings). Its row is in DESIGN.md "Leaves".
//
// OPA reads these through Go's encoding/base64 and encoding/hex over the string's UTF-8 bytes: the standard
// alphabet with padding for base64, the URL alphabet for base64url (decode takes it padded or not), lowercase
// hex. Decoding bytes that are not valid UTF-8 yields U+FFFD per invalid byte, as a Go string read as runes does.

import { CODES, regoError } from '../core/errors.js';
import { defineBuiltin } from '../core/registry.js';

const STD = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const HEX = '0123456789abcdef';

const fail = (message) => {
  throw regoError(CODES.evalBuiltin, message);
};

// The UTF-8 bytes of `text`; a lone surrogate encodes as U+FFFD, as Go ranging over the string reads it.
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

// The string of UTF-8 `bytes`: each invalid byte (bad lead, truncated, overlong, surrogate, past U+10FFFF)
// becomes one U+FFFD and consumes one byte, as Go's utf8.DecodeRune reports it.
function bytesText(bytes) {
  let out = '';
  let i = 0;
  while (i < bytes.length) {
    const b = bytes[i];
    let cp = -1;
    let len = 0;
    if (b < 0x80) { cp = b; len = 1; }
    else if (b >= 0xc2 && b <= 0xdf) { cp = b & 0x1f; len = 2; }
    else if (b >= 0xe0 && b <= 0xef) { cp = b & 0x0f; len = 3; }
    else if (b >= 0xf0 && b <= 0xf4) { cp = b & 0x07; len = 4; }
    if (len > 1) {
      if (i + len > bytes.length) { cp = -1; }
      else {
        for (let j = 1; j < len; j++) {
          const c = bytes[i + j];
          if (c < 0x80 || c > 0xbf) { cp = -1; break; }
          cp = (cp << 6) | (c & 0x3f);
        }
        const min = len === 2 ? 0x80 : len === 3 ? 0x800 : 0x10000;
        if (cp !== -1 && (cp < min || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff))) cp = -1;
      }
    }
    if (cp === -1) { out += '�'; i += 1; }
    else { out += String.fromCodePoint(cp); i += len; }
  }
  return out;
}

function encode64(bytes, alphabet, pad) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const [a, b, c] = [bytes[i], bytes[i + 1], bytes[i + 2]];
    out += alphabet[a >> 2] + alphabet[((a & 3) << 4) | ((b ?? 0) >> 4)];
    if (b === undefined) out += pad ? '==' : '';
    else if (c === undefined) out += alphabet[((b & 15) << 2)] + (pad ? '=' : '');
    else out += alphabet[((b & 15) << 2) | (c >> 6)] + alphabet[c & 63];
  }
  return out;
}

// The bytes of base64 `text` in `alphabet`, or null where Go's decoder refuses it. Padding is required when
// `padded`, forbidden otherwise; carriage returns and newlines are skipped, as Go skips them.
function decode64(text, alphabet, padded) {
  const clean = text.replace(/[\r\n]/g, '');
  const padAt = clean.indexOf('=');
  const body = padAt === -1 ? clean : clean.slice(0, padAt);
  const pads = padAt === -1 ? '' : clean.slice(padAt);
  if (!/^=*$/.test(pads) || pads.length > 2) return null;
  if (padded && (clean.length % 4 !== 0 || (pads.length > 0 && body.length % 4 === 0))) return null;
  if (!padded && pads.length > 0) return null;
  if (body.length % 4 === 1) return null;
  if (padded && pads.length !== (4 - (body.length % 4)) % 4) return null;
  const bytes = [];
  let acc = 0;
  let bits = 0;
  for (const ch of body) {
    const v = alphabet.indexOf(ch);
    if (v === -1) return null;
    acc = (acc << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((acc >> bits) & 0xff);
    }
  }
  return bytes;
}

function decodeOrFail(text, alphabet, padded) {
  const bytes = decode64(text, alphabet, padded);
  if (bytes === null) {
    const clean = text.replace(/[\r\n]/g, '');
    let at = [...clean].findIndex((ch) => alphabet.indexOf(ch) === -1 && ch !== '=');
    if (at === -1) at = Math.max(0, clean.length - (clean.length % 4 || 4));
    fail(`illegal base64 data at input byte ${at}`);
  }
  return bytesText(bytes);
}

function hexDecode(text) {
  const bytes = [];
  for (let i = 0; i + 1 < text.length; i += 2) {
    const pair = [text[i], text[i + 1]];
    const vals = pair.map((ch) => HEX.indexOf(ch.toLowerCase()));
    const bad = vals.findIndex((v) => v === -1);
    if (bad !== -1) {
      const ch = pair[bad];
      fail(`invalid byte: U+${ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')} '${ch}'`);
    }
    bytes.push((vals[0] << 4) | vals[1]);
  }
  if (text.length % 2 === 1) fail('odd length hex string');
  return bytesText(bytes);
}

defineBuiltin('base64.encode', { fn: ([s]) => encode64(utf8Bytes(s), STD, true) });
defineBuiltin('base64.decode', { fn: ([s]) => decodeOrFail(s, STD, true) });
defineBuiltin('base64.is_valid', { fn: ([s]) => decode64(s, STD, true) !== null });
defineBuiltin('base64url.encode', { fn: ([s]) => encode64(utf8Bytes(s), URL, true) });
defineBuiltin('base64url.encode_no_pad', { fn: ([s]) => encode64(utf8Bytes(s), URL, false) });
defineBuiltin('base64url.decode', {
  fn: ([s]) => {
    const bytes = decode64(s, URL, true) ?? decode64(s, URL, false);
    if (bytes === null) return decodeOrFail(s, URL, true);
    return bytesText(bytes);
  },
});
defineBuiltin('hex.encode', {
  fn: ([s]) => utf8Bytes(s).map((b) => HEX[b >> 4] + HEX[b & 15]).join(''),
});
defineBuiltin('hex.decode', { fn: ([s]) => hexDecode(s) });

// base64UrlDecode(text): the bytes of the base64url `text`, padded or not, or null.
export function base64UrlDecode(text) {
  return decode64(text, URL, true) ?? decode64(text, URL, false);
}
