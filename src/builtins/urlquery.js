// L071-urlquery: urlquery.encode, .decode, .encode_object, .decode_object (Go's net/url). Its row is in DESIGN.md
// "Leaves".
//
// OPA's four are Go's url.QueryEscape, url.QueryUnescape, url.Values.Encode over an object of strings, arrays of
// strings and sets of strings, and url.ParseQuery. QueryEscape leaves letters, digits and -_.~ alone, writes a
// space as '+' and every other UTF-8 byte as %XX; QueryUnescape reads '+' as a space and %XX as a byte, and a bad
// escape is Go's EscapeError, `invalid URL escape "%zz"`, the quoted text being the '%' and the two bytes after it
// (fewer at the end), quoted as Go's strconv.Quote quotes a byte string, an invalid UTF-8 byte as \xNN. Decoded
// bytes become a string as Go reads them: each valid UTF-8 sequence its code point, every other byte one U+FFFD.
// ParseQuery splits on '&', skips empty settings, reads a setting without '=' as a key with an empty value, and
// refuses a setting holding a raw ';' with `invalid semicolon separator in query`; it keeps parsing past a bad
// setting and reports the first error, except that a semicolon error replaces an earlier one, as Go's does.
// Values.Encode sorts the keys (the object's own order for string keys) and writes each value in order, so an
// empty array or set contributes nothing.

import { builtinError, operandElementError, operandOf, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray, isSet, isString, objectOf } from '../core/value.js';

const NAME_ENCODE = 'urlquery.encode';
const NAME_DECODE = 'urlquery.decode';
const NAME_ENCODE_OBJECT = 'urlquery.encode_object';
const NAME_DECODE_OBJECT = 'urlquery.decode_object';
const REPLACEMENT = 0xfffd;
const PRINTABLE = /^[\p{L}\p{M}\p{N}\p{P}\p{S}]$/u;
const SHORT_ESCAPES = { 7: '\\a', 8: '\\b', 9: '\\t', 10: '\\n', 11: '\\v', 12: '\\f', 13: '\\r', 34: '\\"', 92: '\\\\' };

// The UTF-8 bytes of `s`; a lone surrogate, which no value here holds, encodes as U+FFFD, as Go encodes one.
function utf8Bytes(s) {
  const bytes = [];
  for (const ch of s) {
    let cp = ch.codePointAt(0);
    if (cp >= 0xd800 && cp <= 0xdfff) cp = REPLACEMENT;
    if (cp < 0x80) bytes.push(cp);
    else if (cp < 0x800) bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    else bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
  }
  return bytes;
}

// Go's utf8.DecodeRune at bytes[i]: [code point, bytes stepped over]. An invalid or truncated sequence is
// [U+FFFD, 1], so each of its bytes is read again on its own; the floor, surrogate and ceiling checks are what
// refuse overlong forms and values past U+10FFFF.
function decodeRune(bytes, i) {
  const b = bytes[i];
  const len = b < 0x80 ? 1 : b >= 0xc2 && b <= 0xdf ? 2 : b >= 0xe0 && b <= 0xef ? 3 : b >= 0xf0 && b <= 0xf4 ? 4 : 0;
  if (len === 0 || i + len > bytes.length) return [REPLACEMENT, 1];
  let cp = b & [0, 0x7f, 0x1f, 0x0f, 0x07][len];
  for (let j = 1; j < len; j += 1) {
    const c = bytes[i + j];
    if (c < 0x80 || c > 0xbf) return [REPLACEMENT, 1];
    cp = (cp << 6) | (c & 0x3f);
  }
  const floor = [0, 0, 0x80, 0x800, 0x10000][len];
  if (cp < floor || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) return [REPLACEMENT, 1];
  return [cp, len];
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

// Go's strconv.Quote of a byte string: a valid sequence quoted as its rune, an invalid byte as \xNN.
function quoteBytes(bytes) {
  let out = '"';
  for (let i = 0; i < bytes.length;) {
    const [cp, size] = decodeRune(bytes, i);
    const ch = String.fromCodePoint(cp);
    if (cp === REPLACEMENT && size === 1 && bytes[i] >= 0x80) out += `\\x${bytes[i].toString(16).padStart(2, '0')}`;
    else if (SHORT_ESCAPES[cp] !== undefined) out += SHORT_ESCAPES[cp];
    else if (cp === 0x20 || (cp > 0x20 && cp < 0x7f) || PRINTABLE.test(ch)) out += ch;
    else if (cp < 0x80) out += `\\x${cp.toString(16).padStart(2, '0')}`;
    else out += cp > 0xffff ? `\\U${cp.toString(16).padStart(8, '0')}` : `\\u${cp.toString(16).padStart(4, '0')}`;
    i += size;
  }
  return `${out}"`;
}

const isAlnum = (b) => (b >= 0x30 && b <= 0x39) || (b >= 0x41 && b <= 0x5a) || (b >= 0x61 && b <= 0x7a);
const UNRESERVED = new Set([0x2d, 0x5f, 0x2e, 0x7e]); // - _ . ~

// Go's url.QueryEscape.
function queryEscape(s) {
  let out = '';
  for (const b of utf8Bytes(s)) {
    if (b === 0x20) out += '+';
    else if (isAlnum(b) || UNRESERVED.has(b)) out += String.fromCharCode(b);
    else out += `%${b.toString(16).toUpperCase().padStart(2, '0')}`;
  }
  return out;
}

const hexValue = (b) => (b >= 0x30 && b <= 0x39 ? b - 0x30
  : b >= 0x61 && b <= 0x66 ? b - 0x57 : b >= 0x41 && b <= 0x46 ? b - 0x37 : -1);

// Go's url.QueryUnescape: [decoded, null], or [null, Go's EscapeError message].
function queryUnescape(s) {
  const src = utf8Bytes(s);
  const bytes = [];
  for (let i = 0; i < src.length; i += 1) {
    const b = src[i];
    if (b === 0x2b) { // '+'
      bytes.push(0x20);
    } else if (b === 0x25) { // '%'
      const hi = i + 1 < src.length ? hexValue(src[i + 1]) : -1;
      const lo = i + 2 < src.length ? hexValue(src[i + 2]) : -1;
      if (hi < 0 || lo < 0) return [null, `invalid URL escape ${quoteBytes(src.slice(i, i + 3))}`];
      bytes.push(hi * 16 + lo);
      i += 2;
    } else {
      bytes.push(b);
    }
  }
  return [stringOfBytes(bytes), null];
}

function encode([arg]) {
  return queryEscape(operandOf(NAME_ENCODE, 1, arg, 'string'));
}

function decode([arg]) {
  const [text, error] = queryUnescape(operandOf(NAME_DECODE, 1, arg, 'string'));
  if (error !== null) throw builtinError(NAME_DECODE, error);
  return text;
}

// The values of one encode_object entry, each checked a string, in the order Values.Encode writes them.
function entryValues(value) {
  if (isString(value)) return [value];
  if (isArray(value) || isSet(value)) {
    const items = isArray(value) ? value : value.values();
    for (const item of items) {
      if (!isString(item)) throw operandElementError(NAME_ENCODE_OBJECT, 1, value, item, 'string');
    }
    return items;
  }
  throw operandTypeError(NAME_ENCODE_OBJECT, 1, value, 'string', 'array', 'set');
}

function encodeObject([arg]) {
  const obj = operandOf(NAME_ENCODE_OBJECT, 1, arg, 'object');
  const parts = [];
  for (const [key, value] of obj.entries()) {
    if (!isString(key)) throw operandTypeError(NAME_ENCODE_OBJECT, 1, key, 'string');
    for (const v of entryValues(value)) parts.push(`${queryEscape(key)}=${queryEscape(v)}`);
  }
  return parts.join('&');
}

// Go's url.ParseQuery: [Map of key to its values in order, the error message or null].
function parseQuery(query) {
  const values = new Map();
  let error = null;
  let rest = query;
  while (rest !== '') {
    const amp = rest.indexOf('&');
    const setting = amp < 0 ? rest : rest.slice(0, amp);
    rest = amp < 0 ? '' : rest.slice(amp + 1);
    if (setting.includes(';')) {
      error = 'invalid semicolon separator in query';
      continue;
    }
    if (setting === '') continue;
    const eq = setting.indexOf('=');
    const [key, keyError] = queryUnescape(eq < 0 ? setting : setting.slice(0, eq));
    const [value, valueError] = keyError === null
      ? queryUnescape(eq < 0 ? '' : setting.slice(eq + 1))
      : [null, keyError];
    if (valueError !== null) {
      if (error === null) error = valueError;
      continue;
    }
    if (!values.has(key)) values.set(key, []);
    values.get(key).push(value);
  }
  return [values, error];
}

function decodeObject([arg]) {
  const [values, error] = parseQuery(operandOf(NAME_DECODE_OBJECT, 1, arg, 'string'));
  if (error !== null) throw builtinError(NAME_DECODE_OBJECT, error);
  return objectOf([...values].map(([key, vs]) => [key, arrayOf(vs)]));
}

defineBuiltin(NAME_ENCODE, { fn: encode });
defineBuiltin(NAME_DECODE, { fn: decode });
defineBuiltin(NAME_ENCODE_OBJECT, { fn: encodeObject });
defineBuiltin(NAME_DECODE_OBJECT, { fn: decodeObject });
