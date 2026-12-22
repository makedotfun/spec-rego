// L071-urlquery: urlquery.encode, .decode, .encode_object, .decode_object (Go's net/url). Its row is
// in DESIGN.md "Leaves".
//
// Go's QueryEscape leaves the alphanumerics and - _ . ~ alone, turns a space into '+', and writes
// every other byte as %XX in upper case hex; QueryUnescape is its inverse and refuses a '%' that is
// not followed by two hex digits. encode_object is Go's url.Values.Encode: the keys sorted, each
// value a string, an array or a set of strings, and every pair joined with '&' as key=value with
// both sides escaped; a set's members are sorted, as a set iterates in OPA's order. decode_object
// is Go's ParseQuery, answering each key's values in the order the query lists them, a key with no
// '=' getting "".

import { arrayOf, objectOf, typeName } from '../core/value.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

const SAFE = /^[A-Za-z0-9\-_.~]$/;

// The UTF-8 bytes of `text`, and back: Go escapes a string's bytes, never its characters.
function utf8Bytes(text) {
  const bytes = [];
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if (cp < 0x80) bytes.push(cp);
    else if (cp < 0x800) bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    else bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
  }
  return bytes;
}

function utf8String(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length;) {
    const byte = bytes[i];
    const size = byte < 0x80 ? 1 : byte < 0xe0 ? 2 : byte < 0xf0 ? 3 : 4;
    let cp = size === 1 ? byte : byte & (0xff >> (size + 1));
    for (let k = 1; k < size; k += 1) cp = (cp << 6) | (bytes[i + k] & 0x3f);
    out += String.fromCodePoint(cp);
    i += size;
  }
  return out;
}

function hex2(byte) {
  return `%${byte.toString(16).toUpperCase().padStart(2, '0')}`;
}

// Go's QueryEscape over the UTF-8 bytes of `text`.
export function queryEscape(text) {
  let out = '';
  for (const byte of utf8Bytes(text)) {
    const char = String.fromCharCode(byte);
    if (byte < 128 && SAFE.test(char)) out += char;
    else if (char === ' ') out += '+';
    else out += hex2(byte);
  }
  return out;
}

const hexValue = (char) => {
  const code = char.charCodeAt(0);
  if (code >= 48 && code <= 57) return code - 48;
  if (code >= 65 && code <= 70) return code - 55;
  if (code >= 97 && code <= 102) return code - 87;
  return -1;
};

// Go's QueryUnescape over the UTF-8 bytes of `text`; a bad escape throws.
export function queryUnescape(name, text) {
  const bytes = [];
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (char === '+') {
      bytes.push(32);
    } else if (char === '%') {
      const hi = hexValue(text[i + 1] ?? '');
      const lo = hexValue(text[i + 2] ?? '');
      if (hi < 0 || lo < 0) throw builtinError(name, `invalid URL escape ${JSON.stringify(text.slice(i, i + 3))}`);
      bytes.push(hi * 16 + lo);
      i += 2;
    } else {
      for (const byte of utf8Bytes(char)) bytes.push(byte);
    }
  }
  return utf8String(bytes);
}

// The values of one key: a string, or the strings of an array or a set.
function valuesOf(name, key, value) {
  const type = typeName(value);
  if (type === 'string') return [value];
  if (type !== 'array' && type !== 'set') {
    throw builtinError(name, `operand 2 must be string, array or set but got ${type}`);
  }
  const items = type === 'set' ? [...value.values()] : value;
  return items.map((item) => operandOf(name, 2, item, 'string'));
}

defineBuiltin('urlquery.encode', {
  fn: ([value]) => queryEscape(operandOf('urlquery.encode', 1, value, 'string')),
});

defineBuiltin('urlquery.decode', {
  fn: ([value]) => queryUnescape('urlquery.decode', operandOf('urlquery.decode', 1, value, 'string')),
});

defineBuiltin('urlquery.encode_object', {
  fn: ([value]) => {
    operandOf('urlquery.encode_object', 1, value, 'object');
    const pairs = [];
    for (const key of [...value.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))) {
      const name = operandOf('urlquery.encode_object', 1, key, 'string');
      for (const item of valuesOf('urlquery.encode_object', name, value.get(key))) {
        pairs.push(`${queryEscape(name)}=${queryEscape(item)}`);
      }
    }
    return pairs.join('&');
  },
});

defineBuiltin('urlquery.decode_object', {
  fn: ([value]) => {
    const text = operandOf('urlquery.decode_object', 1, value, 'string');
    const found = new Map();
    for (const segment of text.split('&')) {
      if (segment === '') continue;
      const at = segment.indexOf('=');
      const rawKey = at < 0 ? segment : segment.slice(0, at);
      const rawValue = at < 0 ? '' : segment.slice(at + 1);
      const key = queryUnescape('urlquery.decode_object', rawKey);
      const item = queryUnescape('urlquery.decode_object', rawValue);
      found.set(key, [...(found.get(key) ?? []), item]);
    }
    const pairs = [...found.keys()].sort().map((key) => [key, arrayOf(found.get(key))]);
    return objectOf(pairs);
  },
});
