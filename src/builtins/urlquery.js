// L071-urlquery: urlquery.encode, .decode, .encode_object, .decode_object (Go's net/url). Its
// row is in DESIGN.md "Leaves".
//
// OPA's v1/topdown/encoding.go (builtinURLQuery*) calls Go's net/url QueryEscape, QueryUnescape,
// Values.Encode and ParseQuery. QueryEscape escapes every UTF-8 byte except alphanumerics and
// - . _ ~, writing space as '+' and other bytes as uppercase %XX. QueryUnescape decodes '+' and
// %XX and reports `invalid URL escape "<up to 3 bytes>"`. encode_object converts the object as
// ast.JSON does (non-string keys become JSON text; sets become arrays), requires each value to
// be a string, array of strings or set of strings (`operand 1 values must be string,
// array[string], or set[string]`), sorts keys bytewise and emits key=value pairs joined by '&'.
// decode_object reads pairs split on '&', skips empty segments, rejects any segment containing
// ';' (`invalid semicolon separator in query`), splits each at the first '=', unescapes key and
// value, and collects values per key in order. A query with more than 10000 '&'-separated
// parameters is `number of URL query parameters exceeded limit`.

import { arrayOf, compareStrings, isArray, isNumber, isObject, isSet, isString, objectOf } from '../core/value.js';
import { builtinError, operandError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { queryEscape, queryUnescape } from './urlquery/percent.js';

const MAX_PARAMS = 10000;
const ENCODE_BAD = 'values must be string, array[string], or set[string]';

function stringArg(name, value) {
  if (!isString(value)) throw operandTypeError(name, 1, value, 'string');
  return value;
}

function jsonQuote(s) {
  let out = '"';
  for (let i = 0; i < s.length; i += 1) {
    const c = s.charCodeAt(i);
    if (c === 34) out += '\\"';
    else if (c === 92) out += '\\\\';
    else if (c === 8) out += '\\b';
    else if (c === 9) out += '\\t';
    else if (c === 10) out += '\\n';
    else if (c === 12) out += '\\f';
    else if (c === 13) out += '\\r';
    else if (c < 32 || c === 60 || c === 62 || c === 38 || c === 0x2028 || c === 0x2029) {
      out += `\\u${c.toString(16).padStart(4, '0')}`;
    } else if (c >= 0xd800 && c <= 0xdfff) {
      const d = s.charCodeAt(i + 1);
      if (c <= 0xdbff && d >= 0xdc00 && d <= 0xdfff) {
        out += s[i] + s[i + 1];
        i += 1;
      } else out += '\\ufffd';
    } else out += s[i];
  }
  return `${out}"`;
}

function jsonText(value) {
  if (value === null) return 'null';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (isNumber(value)) return value.text;
  if (isString(value)) return jsonQuote(value);
  if (isArray(value)) return `[${value.map(jsonText).join(',')}]`;
  if (isSet(value)) return `[${value.values().map(jsonText).join(',')}]`;
  if (isObject(value)) {
    const parts = value.entries().map(([k, v]) => [isString(k) ? k : jsonText(k), v]);
    parts.sort((a, b) => compareStrings(a[0], b[0]));
    return `{${parts.map(([k, v]) => `${jsonQuote(k)}:${jsonText(v)}`).join(',')}}`;
  }
  return 'null';
}

function listOf(items) {
  const out = [];
  for (const item of items) {
    if (!isString(item)) return null;
    out.push(item);
  }
  return out;
}

function convertedValue(value) {
  if (isString(value)) return [value];
  if (isArray(value)) return listOf(value);
  if (isSet(value)) return listOf(value.values());
  return null;
}

function encodeObject([value]) {
  const name = 'urlquery.encode_object';
  if (!isObject(value)) throw operandTypeError(name, 1, value, 'object');
  const converted = new Map();
  for (const [rawKey, rawValue] of value.entries()) {
    const key = isString(rawKey) ? rawKey : jsonText(rawKey);
    converted.set(key, convertedValue(rawValue));
  }
  for (const list of converted.values()) {
    if (list === null) throw operandError(name, 1, ENCODE_BAD);
  }
  const keys = [...converted.keys()].sort(compareStrings);
  const pieces = [];
  for (const key of keys) {
    const encodedKey = queryEscape(key);
    for (const item of converted.get(key)) pieces.push(`${encodedKey}=${queryEscape(item)}`);
  }
  return pieces.join('&');
}

function addParam(map, key, value) {
  const list = map.get(key);
  if (list === undefined) map.set(key, [value]);
  else list.push(value);
}

function parseQuery(text) {
  if (text.split('&').length > MAX_PARAMS) return { error: 'number of URL query parameters exceeded limit' };
  let error = null;
  const params = new Map();
  let rest = text;
  while (rest !== '') {
    const at = rest.indexOf('&');
    const segment = at < 0 ? rest : rest.slice(0, at);
    rest = at < 0 ? '' : rest.slice(at + 1);
    if (segment.includes(';')) {
      error = 'invalid semicolon separator in query';
      continue;
    }
    if (segment === '') continue;
    const eq = segment.indexOf('=');
    const rawKey = eq < 0 ? segment : segment.slice(0, eq);
    const rawValue = eq < 0 ? '' : segment.slice(eq + 1);
    const key = queryUnescape(rawKey);
    if (key.error !== undefined) {
      if (error === null) error = key.error;
      continue;
    }
    const value = queryUnescape(rawValue);
    if (value.error !== undefined) {
      if (error === null) error = value.error;
      continue;
    }
    addParam(params, key.value, value.value);
  }
  return { params, error };
}

defineBuiltin('urlquery.encode', { fn: ([value]) => queryEscape(stringArg('urlquery.encode', value)) });
defineBuiltin('urlquery.decode', {
  fn: ([value]) => {
    const name = 'urlquery.decode';
    const r = queryUnescape(stringArg(name, value));
    if (r.error !== undefined) throw builtinError(name, r.error);
    return r.value;
  },
});
defineBuiltin('urlquery.encode_object', { fn: encodeObject });
defineBuiltin('urlquery.decode_object', {
  fn: ([value]) => {
    const name = 'urlquery.decode_object';
    const text = stringArg(name, value);
    const r = parseQuery(text);
    if (r.error !== null) throw builtinError(name, r.error);
    const pairs = [...r.params].map(([key, values]) => [key, arrayOf(values)]);
    return objectOf(pairs);
  },
});
