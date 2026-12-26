// L071-urlquery: urlquery.encode, .decode, .encode_object, .decode_object (Go's net/url). Its row is in DESIGN.md
// "Leaves".
//
// Go's net/url works on UTF-8 bytes: QueryEscape keeps letters, digits and `-_.~`, writes a space as `+` and every
// other byte as %XX; QueryUnescape reads `+` as a space and %XX as a byte, any malformed escape failing as
// `invalid URL escape "<up to three bytes>"`. Bytes that are not UTF-8 come out as U+FFFD, one per byte, as OPA's
// JSON writes them. ParseQuery splits on `&` (at most 10000 parameters), refuses a `;` in a parameter, skips empty
// ones and keeps the first unescaping error, a semicolon's error winning. encode_object reads its object as ast.JSON
// does (a key that is not a string becomes its JSON text, the later of two equal keys winning) and writes
// url.Values.Encode: keys sorted, a string as one value, an array or set as many, anything else an operand error.

import { builtinError, operandError, operandOf, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { quote } from '../core/text.js';
import { arrayOf, compareStrings, isArray, isNumber, isObject, isSet, isString, objectOf } from '../core/value.js';

const UNRESERVED = /^[A-Za-z0-9\-_.~]$/;
const hex2 = (b) => `%${b.toString(16).toUpperCase().padStart(2, '0')}`;

// The UTF-8 bytes of `s` (a lone surrogate as U+FFFD's).
function bytesOf(s) {
  const out = [];
  for (const ch of s) {
    let cp = ch.codePointAt(0);
    if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
    if (cp < 0x80) out.push(cp);
    else if (cp < 0x800) out.push(0xc0 | (cp >> 6), 0x80 | (cp & 63));
    else if (cp < 0x10000) out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
    else out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
  }
  return out;
}

// Go's utf8.DecodeRune at bytes[i]: [code point, width], an invalid byte as [-1, 1].
function decodeRune(bytes, i) {
  const b = bytes[i];
  if (b < 0x80) return [b, 1];
  const n = b >= 0xf0 ? 4 : b >= 0xe0 ? 3 : 2;
  const lo = { 0xe0: 0xa0, 0xf0: 0x90 }[b] ?? 0x80;
  const hi = { 0xed: 0x9f, 0xf4: 0x8f }[b] ?? 0xbf;
  if (b < 0xc2 || b > 0xf4 || !(bytes[i + 1] >= lo && bytes[i + 1] <= hi)) return [-1, 1];
  let cp = b & (0x7f >> n);
  for (let k = 1; k < n; k += 1) {
    if (k > 1 && !(bytes[i + k] >= 0x80 && bytes[i + k] <= 0xbf)) return [-1, 1];
    cp = (cp << 6) | (bytes[i + k] & 63);
  }
  return [cp, n];
}

// The string of `bytes` as OPA's JSON shows it: each byte outside valid UTF-8 as U+FFFD.
function textOf(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; ) {
    const [cp, w] = decodeRune(bytes, i);
    out += cp < 0 ? '�' : String.fromCodePoint(cp);
    i += w;
  }
  return out;
}

// strconv.Quote of a byte string: runes as quote() writes them, a byte outside UTF-8 as \xNN.
function quoteBytes(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; ) {
    const [cp, w] = decodeRune(bytes, i);
    out += cp < 0 ? `\\x${bytes[i].toString(16).padStart(2, '0')}` : quote(String.fromCodePoint(cp)).slice(1, -1);
    i += w;
  }
  return `"${out}"`;
}

class EscapeError extends Error {}

const isHex = (b) => /^[0-9a-fA-F]$/.test(String.fromCharCode(b ?? 0x20));

/** Go's url.QueryUnescape over `s`'s bytes: the unescaped bytes, or an EscapeError. */
function unescapeBytes(bytes) {
  const out = [];
  for (let i = 0; i < bytes.length; i += 1) {
    if (bytes[i] === 0x25) {
      if (!isHex(bytes[i + 1]) || !isHex(bytes[i + 2])) {
        throw new EscapeError(`invalid URL escape ${quoteBytes(bytes.slice(i, i + 3))}`);
      }
      out.push(parseInt(String.fromCharCode(bytes[i + 1], bytes[i + 2]), 16));
      i += 2;
    } else out.push(bytes[i] === 0x2b ? 0x20 : bytes[i]);
  }
  return out;
}

const queryUnescape = (s) => textOf(unescapeBytes(bytesOf(s)));

function queryEscape(s) {
  let out = '';
  for (const ch of s) {
    if (UNRESERVED.test(ch)) out += ch;
    else if (ch === ' ') out += '+';
    else out += bytesOf(ch).map(hex2).join('');
  }
  return out;
}

function guarded(name, f) {
  try {
    return f();
  } catch (e) {
    if (e instanceof EscapeError) throw builtinError(name, e.message);
    throw e;
  }
}

// Go's encoding/json text of a key (HTML-safe), as ast.JSON names an object key that is not a string.
const JSON_ESCAPES = { 8: 'b', 9: 't', 10: 'n', 12: 'f', 13: 'r', 34: '"', 92: '\\' };
function jsonQuote(s) {
  const parts = [...s].map((ch) => {
    const u = ch.charCodeAt(0);
    if (JSON_ESCAPES[u]) return `\\${JSON_ESCAPES[u]}`;
    const risky = u < 0x20 || ch === '<' || ch === '>' || ch === '&' || u === 0x2028 || u === 0x2029;
    return risky ? `\\u${u.toString(16).padStart(4, '0')}` : ch;
  });
  return `"${parts.join('')}"`;
}

function keyed(obj) {
  const byKey = new Map();
  for (const [k, v] of obj.entries()) byKey.set(isString(k) ? k : jsonText(k), v);
  return byKey;
}

function jsonText(v) {
  if (isString(v)) return jsonQuote(v);
  if (isNumber(v)) return v.text;
  if (isArray(v) || isSet(v)) return `[${[...v].map(jsonText).join(',')}]`;
  if (!isObject(v)) return String(v);
  const byKey = keyed(v);
  const members = [...byKey.keys()].sort(compareStrings).map((k) => `${jsonQuote(k)}:${jsonText(byKey.get(k))}`);
  return `{${members.join(',')}}`;
}

defineBuiltin('urlquery.encode', { fn: ([s]) => queryEscape(operandOf('urlquery.encode', 1, s, 'string')) });

defineBuiltin('urlquery.decode', {
  fn: ([s]) => guarded('urlquery.decode', () => queryUnescape(operandOf('urlquery.decode', 1, s, 'string'))),
});

defineBuiltin('urlquery.encode_object', {
  fn: ([obj]) => {
    const NAME = 'urlquery.encode_object';
    if (!isObject(obj)) throw operandTypeError(NAME, 1, obj, 'object');
    const values = new Map();
    for (const [k, v] of keyed(obj)) {
      const list = isString(v) ? [v] : isArray(v) || isSet(v) ? [...v] : [null];
      if (!list.every(isString)) throw operandError(NAME, 1, 'values must be string, array[string], or set[string]');
      values.set(k, list);
    }
    const keys = [...values.keys()].sort(compareStrings);
    return keys.flatMap((k) => values.get(k).map((v) => `${queryEscape(k)}=${queryEscape(v)}`)).join('&');
  },
});

// Go's url.ParseQuery: [[key, values]...] in first-seen order, or the error it reports.
function parseQuery(query) {
  if (query.split('&').length > 10000) throw new EscapeError('number of URL query parameters exceeded limit');
  const values = new Map();
  let err = null;
  for (const param of query === '' ? [] : query.split('&')) {
    if (param.includes(';')) err = new EscapeError('invalid semicolon separator in query');
    else if (param !== '') {
      const eq = param.indexOf('=');
      try {
        const key = queryUnescape(eq < 0 ? param : param.slice(0, eq));
        const value = queryUnescape(eq < 0 ? '' : param.slice(eq + 1));
        values.set(key, [...(values.get(key) ?? []), value]);
      } catch (e) {
        if (!(e instanceof EscapeError)) throw e;
        err ??= e;
      }
    }
  }
  if (err !== null) throw err;
  return values;
}

defineBuiltin('urlquery.decode_object', {
  fn: ([s]) => {
    const NAME = 'urlquery.decode_object';
    const values = guarded(NAME, () => parseQuery(operandOf(NAME, 1, s, 'string')));
    return objectOf([...values].map(([k, vs]) => [k, arrayOf(vs)]));
  },
});
