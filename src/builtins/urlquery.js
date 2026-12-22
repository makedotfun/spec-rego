// L071-urlquery: urlquery.encode, .decode, .encode_object and .decode_object, Go's net/url query escaping:
// a space is +, unreserved bytes stand, the rest are %XX of the UTF-8 bytes.

import { builtinError, operandElementError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { RegoSet, arrayOf, compareStrings, objectOf } from '../core/value.js';

function utf8Bytes(s) {
  const bytes = [];
  for (const ch of s) {
    let cp = ch.codePointAt(0);
    if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
    if (cp < 0x80) bytes.push(cp);
    else if (cp < 0x800) bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 63));
    else if (cp < 0x10000) bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
    else bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
  }
  return bytes;
}

// Bytes back to a string, a bad UTF-8 byte as U+FFFD (one per byte, as Go ranges a string).
function bytesString(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length;) {
    const b = bytes[i];
    const len = b < 0x80 ? 1 : b >= 0xc2 && b <= 0xdf ? 2 : b >= 0xe0 && b <= 0xef ? 3 : b >= 0xf0 && b <= 0xf4 ? 4 : 0;
    const slice = bytes.slice(i, i + len);
    const text = len > 0 && slice.length === len ? decodeSequence(slice) : null;
    if (text === null) {
      out += '\ufffd';
      i++;
    } else {
      out += text;
      i += len;
    }
  }
  return out;
}

function decodeSequence(slice) {
  if (slice.length === 1) return String.fromCharCode(slice[0]);
  for (let j = 1; j < slice.length; j++) if (slice[j] < 0x80 || slice[j] > 0xbf) return null;
  let cp = slice[0] & (0x7f >> slice.length);
  for (let j = 1; j < slice.length; j++) cp = (cp << 6) | (slice[j] & 63);
  const floor = [0, 0, 0x80, 0x800, 0x10000][slice.length];
  if (cp < floor || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) return null;
  return String.fromCodePoint(cp);
}

const HEX = '0123456789ABCDEF';

function queryEscape(s) {
  let out = '';
  for (const b of utf8Bytes(s)) {
    const ch = String.fromCharCode(b);
    if (/[A-Za-z0-9\-_.~]/.test(ch)) out += ch;
    else if (b === 0x20) out += '+';
    else out += `%${HEX[b >> 4]}${HEX[b & 15]}`;
  }
  return out;
}

// Go's QueryUnescape: the string, or the EscapeError text.
function queryUnescape(s) {
  const bytes = [];
  const chars = [...s];
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (ch === '+') bytes.push(0x20);
    else if (ch !== '%') bytes.push(...utf8Bytes(ch));
    else {
      const pair = chars.slice(i + 1, i + 3).join('');
      if (!/^[0-9A-Fa-f]{2}$/.test(pair)) return { error: `invalid URL escape "%${pair}"` };
      bytes.push(parseInt(pair, 16));
      i += 2;
    }
  }
  return { value: bytesString(bytes) };
}

function encodeObject(object) {
  operandOf('urlquery.encode_object', 1, object, 'object');
  const entries = [...object.entries()];
  for (const [k] of entries) {
    if (typeof k !== 'string') throw operandElementError('urlquery.encode_object', 1, object, k, 'string');
  }
  entries.sort((a, b) => compareStrings(a[0], b[0]));
  const parts = [];
  for (const [k, v] of entries) {
    const values = typeof v === 'string' ? [v] : Array.isArray(v) ? v : v instanceof RegoSet ? v.values() : null;
    if (values === null) {
      throw operandElementError('urlquery.encode_object', 1, object, v, 'string', 'array', 'set');
    }
    for (const item of values) {
      if (typeof item !== 'string') {
        throw operandElementError('urlquery.encode_object', 1, v, item, 'string');
      }
      parts.push(`${queryEscape(k)}=${queryEscape(item)}`);
    }
  }
  return parts.join('&');
}

function decodeObject(text) {
  operandOf('urlquery.decode_object', 1, text, 'string');
  const found = new Map();
  let firstError = null;
  for (const part of text.split('&')) {
    if (part === '') continue;
    if (part.includes(';')) {
      firstError ??= 'invalid semicolon separator in query';
      continue;
    }
    const eq = part.indexOf('=');
    const key = queryUnescape(eq < 0 ? part : part.slice(0, eq));
    const value = queryUnescape(eq < 0 ? '' : part.slice(eq + 1));
    if (key.error !== undefined || value.error !== undefined) {
      firstError ??= key.error ?? value.error;
      continue;
    }
    if (!found.has(key.value)) found.set(key.value, []);
    found.get(key.value).push(value.value);
  }
  if (firstError !== null) throw builtinError('urlquery.decode_object', firstError);
  return objectOf([...found.entries()].map(([k, vs]) => [k, arrayOf(vs)]));
}

function decode(text) {
  operandOf('urlquery.decode', 1, text, 'string');
  const result = queryUnescape(text);
  if (result.error !== undefined) throw builtinError('urlquery.decode', result.error);
  return result.value;
}

defineBuiltin('urlquery.encode', {
  fn: ([s]) => queryEscape(operandOf('urlquery.encode', 1, s, 'string')),
});
defineBuiltin('urlquery.decode', { fn: ([text]) => decode(text) });
defineBuiltin('urlquery.encode_object', { fn: ([object]) => encodeObject(object) });
defineBuiltin('urlquery.decode_object', { fn: ([text]) => decodeObject(text) });
