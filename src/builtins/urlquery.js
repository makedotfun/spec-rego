// L071-urlquery: urlquery.encode, .decode, .encode_object, .decode_object (Go's net/url). Its row is in
// DESIGN.md "Leaves".
//
// Go's QueryEscape and QueryUnescape over the text's UTF-8 bytes: alphanumerics and -_.~ stand, a space is
// '+', every other byte is %XX; decoding reads '+' back to a space and refuses a bad escape in Go's words
// (invalid URL escape "%zz"). encode_object is url.Values.Encode: keys in sorted order, a string value
// once, an array's or set's values each in turn. decode_object is url.ParseQuery: '&'-separated key=value
// pairs (a bare key's value is empty, an empty segment is skipped, a ';' is Go's error), values gathered
// per key in order.

import { builtinError, operandElementError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray, isSet, objectOf } from '../core/value.js';

/** The text as UTF-8 bytes; a lone surrogate encodes as U+FFFD, as a Go string holds no other reading of it. */
function utf8Bytes(text) {
  const bytes = [];
  for (let i = 0; i < text.length; i++) {
    let cp = text.codePointAt(i);
    if (cp > 0xffff) i++;
    if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
    if (cp < 0x80) bytes.push(cp);
    else if (cp < 0x800) bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    else bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
  }
  return bytes;
}

/** The string of UTF-8 bytes, an invalid sequence reading as U+FFFD, as Go's JSON encoding of it does. */
function utf8String(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length;) {
    const b = bytes[i];
    const len = b < 0x80 ? 1 : b < 0xc2 ? 0 : b < 0xe0 ? 2 : b < 0xf0 ? 3 : b < 0xf5 ? 4 : 0;
    let cp = len === 1 ? b : b & (0x7f >> len);
    let ok = len !== 0 && i + len <= bytes.length;
    for (let k = 1; ok && k < len; k++) {
      if ((bytes[i + k] & 0xc0) !== 0x80) ok = false;
      else cp = (cp << 6) | (bytes[i + k] & 0x3f);
    }
    if (ok && len > 1 && (cp < [0, 0, 0x80, 0x800, 0x10000][len] || cp > 0x10ffff
      || (cp >= 0xd800 && cp <= 0xdfff))) ok = false;
    out += String.fromCodePoint(ok ? cp : 0xfffd);
    i += ok ? len : 1;
  }
  return out;
}

const HEX = '0123456789ABCDEF';
const unreserved = (c) => (c >= 0x41 && c <= 0x5a) || (c >= 0x61 && c <= 0x7a) || (c >= 0x30 && c <= 0x39)
  || c === 0x2d || c === 0x5f || c === 0x2e || c === 0x7e; // - _ . ~

/** Go's url.QueryEscape. */
function queryEscape(text) {
  let out = '';
  for (const c of utf8Bytes(text)) {
    if (unreserved(c)) out += String.fromCodePoint(c);
    else if (c === 0x20) out += '+';
    else out += `%${HEX[c >> 4]}${HEX[c & 0x0f]}`;
  }
  return out;
}

const hexValue = (c) => (c >= 0x30 && c <= 0x39 ? c - 0x30
  : c >= 0x61 && c <= 0x66 ? c - 0x61 + 10
    : c >= 0x41 && c <= 0x46 ? c - 0x41 + 10 : -1);

/** Go's strconv.Quote of a short ASCII text, for the escape error's quoted tail. */
function goQuote(text) {
  let out = '"';
  for (const ch of text) {
    const c = ch.codePointAt(0);
    if (ch === '"' || ch === '\\') out += `\\${ch}`;
    else if (c >= 0x20 && c < 0x7f) out += ch;
    else out += `\\x${HEX[c >> 4]}${HEX[c & 0x0f]}`;
  }
  return `${out}"`;
}

/** Go's url.QueryUnescape; a bad escape throws the builtin error of `name`, in Go's words. */
function queryUnescape(name, text) {
  const bytes = utf8Bytes(text);
  const out = [];
  for (let i = 0; i < bytes.length; i++) {
    const c = bytes[i];
    if (c === 0x2b) { out.push(0x20); continue; } // + is a space
    if (c !== 0x25) { out.push(c); continue; } // not %
    const hi = i + 1 < bytes.length ? hexValue(bytes[i + 1]) : -1;
    const lo = i + 2 < bytes.length ? hexValue(bytes[i + 2]) : -1;
    if (hi < 0 || lo < 0) {
      const tail = utf8String(bytes.slice(i, i + 3));
      throw builtinError(name, `invalid URL escape ${goQuote(tail)}`);
    }
    out.push((hi << 4) | lo);
    i += 2;
  }
  return utf8String(out);
}

/** The string values of an encode_object member: a string once, an array's or set's strings in turn. */
function memberValues(name, obj, value) {
  if (typeof value === 'string') return [value];
  if (isArray(value) || isSet(value)) {
    const items = isArray(value) ? value : value.values();
    for (const item of items) {
      if (typeof item !== 'string') throw operandElementError(name, 1, obj, item, 'string');
    }
    return items;
  }
  throw operandElementError(name, 1, obj, value, 'string', 'array', 'set');
}

function encodeObject(name, [obj]) {
  operandOf(name, 1, obj, 'object');
  const parts = [];
  for (const [key, value] of obj.entries()) {
    if (typeof key !== 'string') throw operandElementError(name, 1, obj, key, 'string');
    for (const v of memberValues(name, obj, value)) {
      parts.push(`${queryEscape(key)}=${queryEscape(v)}`);
    }
  }
  return parts.join('&');
}

function decodeObject(name, [text]) {
  operandOf(name, 1, text, 'string');
  const gathered = new Map();
  for (const segment of text.split('&')) {
    if (segment === '') continue;
    if (segment.includes(';')) throw builtinError(name, 'invalid semicolon separator in query');
    const eq = segment.indexOf('=');
    const key = queryUnescape(name, eq === -1 ? segment : segment.slice(0, eq));
    const value = queryUnescape(name, eq === -1 ? '' : segment.slice(eq + 1));
    if (!gathered.has(key)) gathered.set(key, []);
    gathered.get(key).push(value);
  }
  return objectOf([...gathered].map(([k, vs]) => [k, arrayOf(vs)]));
}

defineBuiltin('urlquery.encode', {
  fn: ([text], { name }) => queryEscape(operandOf(name, 1, text, 'string')),
});
defineBuiltin('urlquery.decode', {
  fn: ([text], { name }) => queryUnescape(name, operandOf(name, 1, text, 'string')),
});
defineBuiltin('urlquery.encode_object', { fn: (args, { name }) => encodeObject(name, args) });
defineBuiltin('urlquery.decode_object', { fn: (args, { name }) => decodeObject(name, args) });
