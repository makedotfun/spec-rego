// L071-urlquery: urlquery.encode, .decode, .encode_object, .decode_object (Go's net/url). Its row is in DESIGN.md
// "Leaves".
//
// OPA's topdown/encoding.go over Go's net/url:
//
// - urlquery.encode is url.QueryEscape: every UTF-8 byte but the unreserved ones (letters, digits, `-`, `_`, `.`,
//   `~`) as `%XX` in upper-case hex, and a space as `+`.
// - urlquery.decode is url.QueryUnescape: `+` is a space and `%XX` a byte; a `%` not followed by two hex digits is
//   the error `invalid URL escape "<the % and up to two bytes after it>"`, Go-quoted.
// - urlquery.encode_object takes an object (ast.JSON: a key that is not a string is written as its JSON text, and of
//   two keys with one text the later stands) whose values are strings, or arrays or sets of strings, and writes
//   url.Values.Encode: keys sorted, `key=value` pairs joined by `&`, a key with no values left out.
// - urlquery.decode_object is url.ParseQuery: pairs split on `&`, key and value on the first `=`, both unescaped,
//   every value of a key in order. A pair holding `;` is the error `invalid semicolon separator in query` (which wins
//   over a bad escape anywhere), and otherwise the first bad escape is the error; a bad pair is skipped either way.
//
// A failure of Go's (an error that is not an operand error) is eval_builtin_error `<name>: <Go's message>`.

import { defineBuiltin } from '../core/registry.js';
import { builtinError, operandError, operandOf } from '../core/operands.js';
import { quote } from '../core/text.js';
import { arrayOf, compareStrings, isArray, isObject, isSet, isString, objectOf } from '../core/value.js';
import { fromBytes, runeAt, utf8Bytes } from './urlquery/bytes.js';

const UPPER_HEX = '0123456789ABCDEF';
const VALUES_ERROR = 'values must be string, array[string], or set[string]';

const unreserved = (b) => /[A-Za-z0-9\-_.~]/.test(String.fromCharCode(b));

/** url.QueryEscape. */
function queryEscape(s) {
  let out = '';
  for (const b of utf8Bytes(s)) {
    if (b < 0x80 && unreserved(b)) out += String.fromCharCode(b);
    else if (b === 0x20) out += '+';
    else out += `%${UPPER_HEX[b >> 4]}${UPPER_HEX[b & 15]}`;
  }
  return out;
}

const hexValue = (b) => (b === undefined ? -1 : parseInt(String.fromCharCode(b), 16));
const isHex = (b) => b !== undefined && /[0-9A-Fa-f]/.test(String.fromCharCode(b));

/** Go's strconv.Quote of bytes: each valid rune as text.js quotes it, each bad byte as `\xNN`. */
function quoteBytes(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; ) {
    const [cp, width] = runeAt(bytes, i);
    out += cp < 0 ? `\\x${bytes[i].toString(16).padStart(2, '0')}` : quote(String.fromCodePoint(cp)).slice(1, -1);
    i += width;
  }
  return `"${out}"`;
}

/** url.QueryUnescape: the string, or `{error}` with Go's message. */
function queryUnescape(s) {
  const bytes = utf8Bytes(s);
  const out = [];
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if (b === 0x25) {
      if (!isHex(bytes[i + 1]) || !isHex(bytes[i + 2])) {
        return { error: `invalid URL escape ${quoteBytes(bytes.slice(i, i + 3))}` };
      }
      out.push(hexValue(bytes[i + 1]) * 16 + hexValue(bytes[i + 2]));
      i += 2;
    } else out.push(b === 0x2b ? 0x20 : b);
  }
  return { value: fromBytes(out) };
}

/** The JSON text of a key that is not a string, as Go's json.Encoder writes it (HTML escaping on). */
function jsonText(v) {
  if (isString(v)) {
    const text = JSON.stringify(v);
    return text.replace(/[<>&\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
  }
  if (v === null || v === true || v === false) return String(v);
  if (isArray(v) || isSet(v)) return `[${[...v].map(jsonText).join(',')}]`;
  if (isObject(v)) {
    const pairs = new Map([...v].map(([k, x]) => [isString(k) ? k : jsonText(k), x]));
    const keys = [...pairs.keys()].sort(compareStrings);
    return `{${keys.map((k) => `${jsonText(k)}:${jsonText(pairs.get(k))}`).join(',')}}`;
  }
  return v.text;
}

/** The values of one key of urlquery.encode_object: a string alone, or an array's or a set's strings. */
function paramValues(name, v) {
  if (isString(v)) return [v];
  if ((isArray(v) || isSet(v)) && [...v].every(isString)) return [...v];
  throw operandError(name, 1, VALUES_ERROR);
}

function encodeObject([obj], { name }) {
  if (!isObject(obj)) operandOf(name, 1, obj, 'object');
  const params = new Map();
  for (const [k, v] of obj) params.set(isString(k) ? k : jsonText(k), v);
  const pairs = [];
  for (const [k, v] of params) pairs.push([k, paramValues(name, v)]);
  pairs.sort((a, b) => compareStrings(a[0], b[0]));
  return pairs.flatMap(([k, vs]) => vs.map((v) => `${queryEscape(k)}=${queryEscape(v)}`)).join('&');
}

/** url.ParseQuery: the map from each key to its values, or the error Go reports. */
function parseQuery(query) {
  const params = new Map();
  let error;
  for (const pair of query === '' ? [] : query.split('&')) {
    if (pair.includes(';')) error = 'invalid semicolon separator in query';
    else if (pair !== '') {
      const at = pair.indexOf('=');
      const key = queryUnescape(at < 0 ? pair : pair.slice(0, at));
      const value = key.error === undefined ? queryUnescape(at < 0 ? '' : pair.slice(at + 1)) : key;
      if (value.error !== undefined) error ??= value.error;
      else params.set(key.value, [...(params.get(key.value) ?? []), value.value]);
    }
  }
  return { params, error };
}

function decode([s], { name }) {
  const { value, error } = queryUnescape(operandOf(name, 1, s, 'string'));
  if (error !== undefined) throw builtinError(name, error);
  return value;
}

function decodeObject([s], { name }) {
  const { params, error } = parseQuery(operandOf(name, 1, s, 'string'));
  if (error !== undefined) throw builtinError(name, error);
  return objectOf([...params].map(([k, vs]) => [k, arrayOf(vs)]));
}

defineBuiltin('urlquery.encode', { fn: ([s], { name }) => queryEscape(operandOf(name, 1, s, 'string')) });
defineBuiltin('urlquery.decode', { fn: decode });
defineBuiltin('urlquery.encode_object', { fn: encodeObject });
defineBuiltin('urlquery.decode_object', { fn: decodeObject });
