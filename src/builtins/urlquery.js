// L071-urlquery: urlquery.encode, .decode, .encode_object, .decode_object (Go's net/url). Its row is in DESIGN.md
// "Leaves".
//
// encode is Go's url.QueryEscape and decode its url.QueryUnescape: a space is '+', the unreserved bytes
// [A-Za-z0-9-_.~] stand, every other byte of the UTF-8 text is %XX in upper-case hex, and '+' reads back as a
// space. A '%' not followed by two hex digits is Go's EscapeError. Bytes a decode yields that are no well-formed
// UTF-8 read back as U+FFFD, as OPA's JSON output writes them.
//
// encode_object is OPA's: the operand read as JSON, so its keys must be strings (else the operand is refused as
// no object) and a set value arrives as an array in compare() order; a value is a string, or an array or set of
// strings, else the operand error below. The pairs are Go's url.Values.Encode: keys in byte order, each key and
// value QueryEscape'd, joined key=value with '&'; an empty array or set contributes no pair.
// decode_object is Go's url.ParseQuery: pairs split on '&' (a ';' anywhere in a pair is its error), key and
// value QueryUnescape'd, a pair without '=' an empty value, empty pairs skipped, and each key's values gathered
// in order into an array.

import { builtinError, operandError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, compareStrings, isArray, isObject, isSet, objectOf } from '../core/value.js';

const REPLACEMENT = String.fromCodePoint(0xfffd);
const HEX = '0123456789ABCDEF';

/** The UTF-8 bytes of `s`, a lone surrogate written as U+FFFD (no Go string holds one). */
function utf8Of(s) {
  const out = [];
  for (const ch of s) {
    let cp = ch.codePointAt(0);
    if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
    const n = cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
    const tail = [];
    for (let k = 1; k < n; k += 1) {
      tail.unshift(0x80 | (cp & 63));
      cp >>= 6;
    }
    out.push(n === 1 ? cp : ((0xff00 >> n) & 0xff) | cp, ...tail);
  }
  return out;
}

/** The text of UTF-8 `bytes`, each byte that starts no well-formed sequence read as U+FFFD (Go's utf8.DecodeRune). */
function textOf(bytes) {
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

const unreserved = (b) =>
  (b >= 0x41 && b <= 0x5a) || (b >= 0x61 && b <= 0x7a) || (b >= 0x30 && b <= 0x39) ||
  b === 0x2d || b === 0x5f || b === 0x2e || b === 0x7e;

/** Go's url.QueryEscape of `s`. */
function queryEscape(s) {
  let out = '';
  for (const b of utf8Of(s)) {
    if (b === 0x20) out += '+';
    else if (unreserved(b)) out += String.fromCharCode(b);
    else out += `%${HEX[b >> 4]}${HEX[b & 15]}`;
  }
  return out;
}

const hexValue = (ch) => {
  const c = ch.charCodeAt(0);
  if (c >= 0x30 && c <= 0x39) return c - 0x30;
  if (c >= 0x41 && c <= 0x46) return c - 0x41 + 10;
  if (c >= 0x61 && c <= 0x66) return c - 0x61 + 10;
  return -1;
};

/** Go's strconv.Quote of a short escape text, for EscapeError's message. */
function quoted(s) {
  let out = '"';
  for (const ch of s) {
    const cp = ch.codePointAt(0);
    if (ch === '"' || ch === '\\') out += `\\${ch}`;
    else if (cp >= 0x20 && cp < 0x7f) out += ch;
    else if (cp < 0x80) out += `\\x${HEX[cp >> 4].toLowerCase()}${HEX[cp & 15].toLowerCase()}`;
    else out += ch;
  }
  return `${out}"`;
}

/** Go's url.QueryUnescape of `s`, or null and the EscapeError message in `err`. */
function queryUnescape(s, err) {
  const bytes = [];
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    if (ch === '+') {
      bytes.push(0x20);
    } else if (ch === '%') {
      const hi = i + 1 < s.length ? hexValue(s[i + 1]) : -1;
      const lo = i + 2 < s.length ? hexValue(s[i + 2]) : -1;
      if (hi < 0 || lo < 0) {
        err.message = `invalid URL escape ${quoted(s.slice(i, i + 3))}`;
        return null;
      }
      bytes.push(hi * 16 + lo);
      i += 2;
    } else {
      // One code point at a time, so a surrogate pair stays one character.
      const cp = s.codePointAt(i);
      bytes.push(...utf8Of(String.fromCodePoint(cp)));
      if (cp > 0xffff) i += 1;
    }
  }
  return textOf(bytes);
}

defineBuiltin('urlquery.encode', {
  fn: ([s]) => queryEscape(operandOf('urlquery.encode', 1, s, 'string')),
});

defineBuiltin('urlquery.decode', {
  fn: ([s]) => {
    operandOf('urlquery.decode', 1, s, 'string');
    const err = {};
    const out = queryUnescape(s, err);
    if (out === null) throw builtinError('urlquery.decode', err.message);
    return out;
  },
});

defineBuiltin('urlquery.encode_object', {
  fn: ([object]) => {
    // OPA reads the operand as JSON first: no object, or an object with a non-string key, is no map[string]any.
    if (!isObject(object) || object.keys().some((k) => typeof k !== 'string')) {
      throw operandError('urlquery.encode_object', 1, `must be object but got ${isObject(object) ? 'object' : typeOf(object)}`);
    }
    const pairs = [];
    for (const [key, value] of object.entries()) {
      const values = typeof value === 'string' ? [value] : isArray(value) ? value : isSet(value) ? value.values() : null;
      if (values === null || values.some((v) => typeof v !== 'string')) {
        throw operandError('urlquery.encode_object', 1, 'values must be string, array[string], or set[string]');
      }
      for (const v of values) pairs.push([key, v]);
    }
    // url.Values.Encode sorts by key; the values under one key keep their order.
    pairs.sort((a, b) => compareStrings(a[0], b[0]));
    return pairs.map(([k, v]) => `${queryEscape(k)}=${queryEscape(v)}`).join('&');
  },
});

/** OPA's name of `v`'s type, for the encode_object operand error above. */
function typeOf(v) {
  if (v === null) return 'null';
  if (typeof v === 'boolean') return 'boolean';
  if (typeof v === 'string') return 'string';
  if (isArray(v)) return 'array';
  if (isSet(v)) return 'set';
  return 'number';
}

defineBuiltin('urlquery.decode_object', {
  fn: ([s]) => {
    operandOf('urlquery.decode_object', 1, s, 'string');
    const gathered = new Map();
    for (const pair of s.split('&')) {
      if (pair === '') continue;
      if (pair.includes(';')) throw builtinError('urlquery.decode_object', 'invalid semicolon separator in query');
      const eq = pair.indexOf('=');
      const err = {};
      const key = queryUnescape(eq < 0 ? pair : pair.slice(0, eq), err);
      if (key === null) throw builtinError('urlquery.decode_object', err.message);
      const value = queryUnescape(eq < 0 ? '' : pair.slice(eq + 1), err);
      if (value === null) throw builtinError('urlquery.decode_object', err.message);
      if (!gathered.has(key)) gathered.set(key, []);
      gathered.get(key).push(value);
    }
    return objectOf([...gathered].map(([k, vs]) => [k, arrayOf(vs)]));
  },
});
