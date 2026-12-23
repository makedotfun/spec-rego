// L071-urlquery: urlquery.encode, .decode, .encode_object, .decode_object (DESIGN.md "Leaves"), Go's
// net/url as OPA's topdown urlquery builtins call it. encode is url.QueryEscape: the unreserved bytes
// A-Za-z0-9 and -_.~ stand, a space is '+', every other byte of the string's UTF-8 is %XX with uppercase
// hex. decode is url.QueryUnescape: '+' is a space, %XX is a byte, and a '%' with no two hex digits after
// it is OPA's eval_builtin_error `invalid URL escape "%zz"`: Go's EscapeError holds the three bytes
// from the '%' (fewer at the string's end) and quotes them with strconv.Quote, so a multi-byte
// character after the '%' is cut at the third byte and its orphaned bytes are written \xNN. The bytes
// a decode answers are read back as UTF-8 the way Go reads a string: each byte that starts no well-formed
// sequence (an overlong form, a surrogate half, a truncated tail) is one U+FFFD. encode_object builds a
// url.Values — a string value one pair, an array's or set's elements one pair each in the value's own
// order (a set's in compare() order), an empty array or set no pair at all — and answers Values.Encode:
// keys in byte order, each key and value escaped. The object first goes through OPA's ast.JSON: a key
// that is not a string is written as its compact Go JSON text (HTML escapes and all, a set an array),
// and of two keys landing on one text the later in compare() order stands alone, the earlier entry
// dropped whole, its value never checked.
// A value of any other shape is OPA's eval_type_error `operand 1 values must be string, array[string], or
// set[string]`. decode_object is url.ParseQuery: pairs split on '&', key and value on the first '='
// (no '=' an empty value, an empty pair skipped), both sides unescaped, a key's values gathered in the
// order met. A pair holding ';' is the error `invalid semicolon separator in query`, which stands over
// any escape error met before or after it; otherwise the first escape error stands.

import { builtinError, operandError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, compareStrings, isArray, isObject, isSet, isString, objectOf } from '../core/value.js';

const HEX = '0123456789ABCDEF';
const REPLACEMENT = String.fromCodePoint(0xfffd);

// The UTF-8 bytes of a string, a lone surrogate written as U+FFFD (no Go string holds one).
function utf8Bytes(s) {
  const bytes = [];
  for (const ch of s) {
    let cp = ch.codePointAt(0);
    if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
    if (cp < 0x80) bytes.push(cp);
    else if (cp < 0x800) bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    else {
      bytes.push(
        0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f),
      );
    }
  }
  return bytes;
}

// The code point of the well-formed UTF-8 sequence starting at bytes[i], or -1 when there is none: the
// second byte's range is what refuses overlong forms, surrogate halves and values past U+10FFFF, and a
// sequence cut short by the end refuses its first byte alone. The size is the sequence's byte count.
function utf8Sequence(bytes, i) {
  const b0 = bytes[i];
  const size = b0 >= 0xc2 && b0 <= 0xdf ? 2 : b0 >= 0xe0 && b0 <= 0xef ? 3 : b0 >= 0xf0 && b0 <= 0xf4 ? 4 : 0;
  if (size === 0) return [-1, 1];
  const lo = b0 === 0xe0 ? 0xa0 : b0 === 0xf0 ? 0x90 : 0x80;
  const hi = b0 === 0xed ? 0x9f : b0 === 0xf4 ? 0x8f : 0xbf;
  let cp = b0 & (0x7f >> size);
  for (let j = 1; j < size; j += 1) {
    const b = bytes[i + j];
    const ok = j === 1 ? b >= lo && b <= hi : b >= 0x80 && b <= 0xbf;
    if (!ok) return [-1, 1];
    cp = (cp << 6) | (b & 0x3f);
  }
  return [cp, size];
}

// The text of UTF-8 bytes, each byte that starts no well-formed sequence read as U+FFFD (Go's
// utf8.DecodeRune).
function utf8Text(bytes) {
  let out = '';
  let i = 0;
  while (i < bytes.length) {
    if (bytes[i] < 0x80) {
      out += String.fromCodePoint(bytes[i]);
      i += 1;
      continue;
    }
    const [cp, size] = utf8Sequence(bytes, i);
    out += cp < 0 ? REPLACEMENT : String.fromCodePoint(cp);
    i += size;
  }
  return out;
}

const unreserved = (b) =>
  (b >= 0x41 && b <= 0x5a) || (b >= 0x61 && b <= 0x7a) || (b >= 0x30 && b <= 0x39) ||
  b === 0x2d || b === 0x5f || b === 0x2e || b === 0x7e;

// url.QueryEscape.
function queryEscape(s) {
  let out = '';
  for (const b of utf8Bytes(s)) {
    if (unreserved(b)) out += String.fromCodePoint(b);
    else if (b === 0x20) out += '+';
    else out += `%${HEX[b >> 4]}${HEX[b & 0x0f]}`;
  }
  return out;
}

const SHORT_ESCAPES = { 7: '\\a', 8: '\\b', 9: '\\t', 10: '\\n', 11: '\\v', 12: '\\f', 13: '\\r', 34: '\\"', 92: '\\\\' };
const PRINTABLE = /^[\p{L}\p{M}\p{N}\p{P}\p{S}]$/u;
const lowerHex = (n, width) => n.toString(16).padStart(width, '0');

// strconv.Quote of a Go string given as its bytes: a well-formed sequence is its rune, written as
// itself when printable and as \uNNNN when not; a byte that starts no well-formed sequence (one
// orphaned by the three-byte cut of an invalid escape) is \xNN; ASCII controls take the short
// escapes or \xNN, as core/text.js quote() writes a whole string.
function quoteBytes(bytes) {
  let out = '"';
  let i = 0;
  while (i < bytes.length) {
    const b = bytes[i];
    if (b < 0x80) {
      if (SHORT_ESCAPES[b] !== undefined) out += SHORT_ESCAPES[b];
      else if (b >= 0x20 && b < 0x7f) out += String.fromCodePoint(b);
      else out += `\\x${lowerHex(b, 2)}`;
      i += 1;
      continue;
    }
    const [cp, size] = utf8Sequence(bytes, i);
    if (cp < 0) {
      out += `\\x${lowerHex(b, 2)}`;
      i += 1;
      continue;
    }
    const ch = String.fromCodePoint(cp);
    out += PRINTABLE.test(ch) ? ch : cp > 0xffff ? `\\U${lowerHex(cp, 8)}` : `\\u${lowerHex(cp, 4)}`;
    i += size;
  }
  return `${out}"`;
}

const hexValue = (ch) => {
  const c = ch.codePointAt(0);
  if (c >= 0x30 && c <= 0x39) return c - 0x30;
  if (c >= 0x41 && c <= 0x46) return c - 0x37;
  if (c >= 0x61 && c <= 0x66) return c - 0x57;
  return -1;
};

// url.QueryUnescape, its failure thrown as the builtin's own error.
function queryUnescape(name, s) {
  const bytes = [];
  let i = 0;
  while (i < s.length) {
    const ch = String.fromCodePoint(s.codePointAt(i));
    if (ch === '+') bytes.push(0x20);
    else if (ch !== '%') bytes.push(...utf8Bytes(ch));
    else {
      const hi = i + 1 < s.length ? hexValue(s[i + 1]) : -1;
      const lo = i + 2 < s.length ? hexValue(s[i + 2]) : -1;
      if (hi < 0 || lo < 0) {
        // Go's EscapeError is s[i:i+3] in bytes, not characters.
        throw builtinError(name, `invalid URL escape ${quoteBytes(utf8Bytes(s.slice(i)).slice(0, 3))}`);
      }
      bytes.push((hi << 4) | lo);
      i += 2;
    }
    i += ch.length;
  }
  return utf8Text(bytes);
}

function encode([value]) {
  return queryEscape(operandOf('urlquery.encode', 1, value, 'string'));
}

function decode([value]) {
  return queryUnescape('urlquery.decode', operandOf('urlquery.decode', 1, value, 'string'));
}

// Go's string order: byte by byte of the UTF-8, which for well-formed text is code point order (a
// UTF-16 unit order would put an astral character before U+E000..U+FFFF, and Go does not).
function compareKeys(a, b) {
  const ba = utf8Bytes(a);
  const bb = utf8Bytes(b);
  for (let i = 0; i < Math.min(ba.length, bb.length); i += 1) {
    if (ba[i] !== bb[i]) return ba[i] - bb[i];
  }
  return ba.length - bb.length;
}

const valuesError = () =>
  operandError('urlquery.encode_object', 1, 'values must be string, array[string], or set[string]');

// The strings one encode_object value answers: itself, or an array's or set's elements.
function valueStrings(value) {
  if (isString(value)) return [value];
  if (!isArray(value) && !isSet(value)) throw valuesError();
  const items = isArray(value) ? value : value.values();
  for (const item of items) if (!isString(item)) throw valuesError();
  return items;
}

// A string as Go's encoding/json writes it, HTML-safe escapes included (json.Marshal's default):
// JSON.stringify's text with <, >, &, U+2028 and U+2029 then written as \\uXXXX.
const jsonQuote = (s) => JSON.stringify(s).replace(/[<>&\u2028\u2029]/g,
  (ch) => `\\u${lowerHex(ch.codePointAt(0), 4)}`);

// The compact Go JSON text of a value, as ast.JSON plus json.Marshal write a non-string key: a set
// is an array in compare() order, an object's keys are their own JSON texts (a string key itself),
// sorted, of two landing on one text the later in compare() order standing, a number its own text.
function jsonText(v) {
  if (isString(v)) return jsonQuote(v);
  if (isArray(v) || isSet(v)) return `[${(isSet(v) ? v.values() : v).map(jsonText).join(',')}]`;
  if (isObject(v)) {
    const byKey = new Map();
    for (const [key, item] of v.entries()) byKey.set(isString(key) ? key : jsonText(key), item);
    const pairs = [...byKey.entries()].sort((a, b) => compareStrings(a[0], b[0]));
    return `{${pairs.map(([key, item]) => `${jsonQuote(key)}:${jsonText(item)}`).join(',')}}`;
  }
  if (v === null || v === true || v === false) return String(v);
  return v.text;
}

function encodeObject([value]) {
  operandOf('urlquery.encode_object', 1, value, 'object');
  // ast.JSON first: entries arrive in compare() order and a later key landing on an earlier one's
  // text replaces it whole, so only the surviving values are checked below.
  const surviving = new Map();
  for (const [key, item] of value.entries()) surviving.set(isString(key) ? key : jsonText(key), item);
  const pairs = [];
  for (const key of [...surviving.keys()].sort(compareKeys)) {
    for (const item of valueStrings(surviving.get(key))) {
      pairs.push(`${queryEscape(key)}=${queryEscape(item)}`);
    }
  }
  return pairs.join('&');
}

// One side of a decode_object pair unescaped, or null with the error's message in `held` when it is the
// first failure met (url.ParseQuery keeps the first escape error and goes on).
function unescapeSide(text, held) {
  try {
    return queryUnescape('urlquery.decode_object', text);
  } catch (e) {
    if (held.message === null) held.message = e.message.replace('urlquery.decode_object: ', '');
    return null;
  }
}

function decodeObject([value]) {
  operandOf('urlquery.decode_object', 1, value, 'string');
  const byKey = new Map();
  const held = { message: null };
  let semicolon = false;
  for (const pair of value.split('&')) {
    if (pair.includes(';')) {
      semicolon = true;
      continue;
    }
    if (pair === '') continue;
    const eq = pair.indexOf('=');
    const key = unescapeSide(eq < 0 ? pair : pair.slice(0, eq), held);
    if (key === null) continue;
    const item = unescapeSide(eq < 0 ? '' : pair.slice(eq + 1), held);
    if (item === null) continue;
    const heldValues = byKey.get(key) ?? [];
    heldValues.push(item);
    byKey.set(key, heldValues);
  }
  if (semicolon) throw builtinError('urlquery.decode_object', 'invalid semicolon separator in query');
  if (held.message !== null) throw builtinError('urlquery.decode_object', held.message);
  return objectOf([...byKey].map(([key, items]) => [key, arrayOf(items)]));
}

defineBuiltin('urlquery.encode', { fn: encode });
defineBuiltin('urlquery.decode', { fn: decode });
defineBuiltin('urlquery.encode_object', { fn: encodeObject });
defineBuiltin('urlquery.decode_object', { fn: decodeObject });
