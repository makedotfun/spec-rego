// L071-urlquery: urlquery.encode, .decode, .encode_object, .decode_object (Go's net/url).
// Its row is in DESIGN.md "Leaves". OPA v1.23.0 implements these in v1/topdown/encoding.go.
//
// QueryEscape leaves only ASCII letters, digits and -_.~ alone; space becomes +. QueryUnescape
// validates %XX over UTF-8 bytes and quotes the first bad three-byte prefix as Go does. Invalid
// decoded UTF-8 becomes one U+FFFD per invalid byte, matching OPA's JSON output and our string model.
// encode_object first takes ast.JSON's view: non-string keys become compact, HTML-safe JSON text,
// sets become arrays, and colliding JSON keys keep the later Rego key. Only strings and collections
// of strings are accepted as values; empty collections emit no pair. Keys sort before escaping.
// decode_object discards ParseQuery's partial result on any error. Literal semicolons override
// earlier escape errors; otherwise the first bad escape wins, checking a pair's key before its value.
// The reference's Go 1.27 build rejects more than 10,000 segments, counting empty segments first.

import { builtinError, operandError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, compareStrings, isArray, isObject, isSet, isString, objectOf } from '../core/value.js';
import { byteQuote, fromBytes, toBytes } from './urlquery/utf8.js';

const ENCODE_OBJECT = 'urlquery.encode_object';
const hex = (byte) => byte.toString(16).toUpperCase().padStart(2, '0');

function escapeQuery(s) {
  return encodeURIComponent(s).replace(/[!'()*]|%20/g, (ch) => ch === '%20' ? '+' : `%${hex(ch.charCodeAt(0))}`);
}

function unhex(byte) {
  if (byte >= 48 && byte <= 57) return byte - 48;
  if (byte >= 65 && byte <= 70) return byte - 55;
  if (byte >= 97 && byte <= 102) return byte - 87;
  return -1;
}

function unescapeBytes(s, name) {
  const bytes = toBytes(s);
  const decoded = [];
  for (let i = 0; i < bytes.length; i += 1) {
    if (bytes[i] === 37) {
      const high = unhex(bytes[i + 1]);
      const low = unhex(bytes[i + 2]);
      if (high < 0 || low < 0) {
        throw builtinError(name, `invalid URL escape ${byteQuote(bytes.slice(i, i + 3))}`);
      }
      decoded.push(high * 16 + low);
      i += 2;
    } else {
      decoded.push(bytes[i] === 43 ? 32 : bytes[i]);
    }
  }
  return decoded;
}

// JSON's string escaping, with Go encoding/json's additional HTML and line-separator escapes.
const jsonString = (s) => JSON.stringify(s).replace(/[<>&\u2028\u2029]/g,
  (ch) => `\\u${ch.codePointAt(0).toString(16).padStart(4, '0')}`);

function jsonEntries(object) {
  const named = new Map();
  for (const [key, value] of object) named.set(isString(key) ? key : jsonKey(key), value);
  return [...named].sort(([a], [b]) => compareStrings(a, b));
}

// ast.JSON recursively converts composite keys (including sets), then json.Encoder writes them.
function jsonKey(key) {
  if (isString(key)) return jsonString(key);
  if (isObject(key)) {
    return `{${jsonEntries(key).map(([k, v]) => `${jsonString(k)}:${jsonKey(v)}`).join(',')}}`;
  }
  if (isArray(key) || isSet(key)) return `[${[...key].map(jsonKey).join(',')}]`;
  return key === null || typeof key === 'boolean' ? String(key) : key.text;
}

function objectValues(value) {
  const values = isString(value) ? [value] : isArray(value) || isSet(value) ? [...value] : null;
  if (values === null || values.some((v) => !isString(v))) {
    throw operandError(ENCODE_OBJECT, 1, 'values must be string, array[string], or set[string]');
  }
  return values;
}

function encodeObject([object]) {
  operandOf(ENCODE_OBJECT, 1, object, 'object');
  const pairs = [];
  for (const [key, value] of jsonEntries(object)) {
    const prefix = `${escapeQuery(key)}=`;
    for (const item of objectValues(value)) pairs.push(prefix + escapeQuery(item));
  }
  return pairs.join('&');
}

function decodeObject([raw], { name }) {
  const query = operandOf(name, 1, raw, 'string');
  const segments = query.split('&');
  if (segments.length > 10000) throw builtinError(name, 'number of URL query parameters exceeded limit');
  const values = new Map();
  let error;
  for (const segment of segments) {
    if (segment.includes(';')) {
      error = builtinError(name, 'invalid semicolon separator in query');
      continue;
    }
    if (segment === '') continue;
    const equal = segment.indexOf('=');
    const key = equal < 0 ? segment : segment.slice(0, equal);
    const value = equal < 0 ? '' : segment.slice(equal + 1);
    try {
      const keyBytes = unescapeBytes(key, name);
      const keyId = keyBytes.map(hex).join('');
      const decodedValue = fromBytes(unescapeBytes(value, name));
      if (!values.has(keyId)) values.set(keyId, [fromBytes(keyBytes), []]);
      values.get(keyId)[1].push(decodedValue);
    } catch (err) {
      error ??= err;
    }
  }
  if (error !== undefined) throw error;
  // Distinct raw byte keys can become the same well-formed JSON key. Go emits them in byte
  // order, so keep the last one's values, rather than merging unrelated invalid-byte keys.
  const sorted = [...values].sort(([a], [b]) => compareStrings(a, b));
  return objectOf(sorted.map(([, [key, items]]) => [key, arrayOf(items)]));
}

defineBuiltin('urlquery.encode', {
  fn: ([s], { name }) => escapeQuery(operandOf(name, 1, s, 'string')),
});
defineBuiltin('urlquery.decode', {
  fn: ([s], { name }) => fromBytes(unescapeBytes(operandOf(name, 1, s, 'string'), name)),
});
defineBuiltin(ENCODE_OBJECT, { fn: encodeObject });
defineBuiltin('urlquery.decode_object', { fn: decodeObject });
