// L071-urlquery: urlquery.encode, .decode, .encode_object, .decode_object (Go's net/url).
// Semantics are OPA v1.23.0's, which is Go's url.QueryEscape / QueryUnescape / Values.Encode /
// ParseQuery: a space is `+`, the unreserved bytes [A-Za-z0-9-_.~] stand, every other byte of the
// UTF-8 text is %XX with uppercase hex; decoding turns `+` back to a space and %XX to its byte,
// the bytes then read as UTF-8 (an invalid sequence shows as U+FFFD, as Go's JSON encoding of
// such a string does). A bad escape is the eval_builtin_error with Go's message,
// `invalid URL escape "%zz"`. encode_object takes an object of string keys to a string, an array
// of strings or a set of strings and writes Go's Values.Encode: keys in byte order, each value
// in turn, key and value query-escaped, joined `k=v&k=v`. decode_object is ParseQuery: parts
// split on `&`, an empty part skipped, a part without `=` a key with the empty value, repeated
// keys gathered into one array in order; a `;` in a part or a bad escape is the builtin error
// (Go keeps the good parts, but OPA reports the error and the call is undefined).

import { builtinError, operandElementError, operandError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isSet, objectOf, typeName } from '../core/value.js';

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8');
const HEX = '0123456789ABCDEF';

function queryEscape(text) {
  let out = '';
  for (const byte of encoder.encode(text)) {
    const alnum = (byte >= 0x30 && byte <= 0x39) || (byte >= 0x41 && byte <= 0x5a)
      || (byte >= 0x61 && byte <= 0x7a);
    if (alnum || byte === 0x2d || byte === 0x5f || byte === 0x2e || byte === 0x7e) {
      out += String.fromCharCode(byte);
    } else if (byte === 0x20) {
      out += '+';
    } else {
      out += `%${HEX[byte >> 4]}${HEX[byte & 0x0f]}`;
    }
  }
  return out;
}

function hexValue(ch) {
  if (ch >= '0' && ch <= '9') return ch.charCodeAt(0) - 0x30;
  if (ch >= 'a' && ch <= 'f') return ch.charCodeAt(0) - 0x61 + 10;
  if (ch >= 'A' && ch <= 'F') return ch.charCodeAt(0) - 0x41 + 10;
  return -1;
}

// Go's QueryUnescape of `text`, or null with the EscapeError text left in `err.message`.
function queryUnescape(text, err) {
  const bytes = [];
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '+') {
      bytes.push(0x20);
    } else if (ch === '%') {
      const hi = i + 1 < text.length ? hexValue(text[i + 1]) : -1;
      const lo = i + 2 < text.length ? hexValue(text[i + 2]) : -1;
      if (hi < 0 || lo < 0) {
        err.message = `invalid URL escape "${text.slice(i, i + 3)}"`;
        return null;
      }
      bytes.push(hi * 16 + lo);
      i += 2;
    } else {
      // A literal character stands as its UTF-8 bytes.
      const cp = text.codePointAt(i);
      for (const byte of encoder.encode(String.fromCodePoint(cp))) bytes.push(byte);
      if (cp > 0xffff) i++;
    }
  }
  return decoder.decode(new Uint8Array(bytes));
}

function decode(name, text) {
  const err = {};
  const out = queryUnescape(text, err);
  if (out === null) throw builtinError(name, err.message);
  return out;
}

function encodeObject([obj]) {
  const name = 'urlquery.encode_object';
  operandOf(name, 1, obj, 'object');
  const parts = [];
  // Entries iterate in OPA's string order, which is Go's byte order for the keys.
  for (const [key, value] of obj.entries()) {
    if (typeof key !== 'string') {
      throw operandError(name, 1, `keys must be strings but got ${typeName(key)}`);
    }
    let values;
    if (typeof value === 'string') values = [value];
    else if (isArray(value) || isSet(value)) values = [...value];
    else throw operandElementError(name, 1, obj, value, 'string', 'array', 'set');
    for (const v of values) {
      if (typeof v !== 'string') throw operandElementError(name, 1, obj, v, 'string');
      parts.push(`${queryEscape(key)}=${queryEscape(v)}`);
    }
  }
  return parts.join('&');
}

function decodeObject([text]) {
  const name = 'urlquery.decode_object';
  operandOf(name, 1, text, 'string');
  const gathered = new Map();
  let failure = null;
  for (const part of text.split('&')) {
    if (part.includes(';')) {
      failure = 'invalid semicolon separator in query';
      continue;
    }
    if (part === '') continue;
    const eq = part.indexOf('=');
    const rawKey = eq < 0 ? part : part.slice(0, eq);
    const rawValue = eq < 0 ? '' : part.slice(eq + 1);
    const err = {};
    const key = queryUnescape(rawKey, err);
    const value = key === null ? null : queryUnescape(rawValue, err);
    if (value === null) {
      failure = err.message;
      continue;
    }
    if (!gathered.has(key)) gathered.set(key, []);
    gathered.get(key).push(value);
  }
  if (failure !== null) throw builtinError(name, failure);
  return objectOf([...gathered.entries()].map(([k, vs]) => [k, Object.freeze(vs)]));
}

defineBuiltin('urlquery.encode', {
  fn: ([x]) => queryEscape(operandOf('urlquery.encode', 1, x, 'string')),
});
defineBuiltin('urlquery.decode', {
  fn: ([x]) => decode('urlquery.decode', operandOf('urlquery.decode', 1, x, 'string')),
});
defineBuiltin('urlquery.encode_object', { fn: encodeObject });
defineBuiltin('urlquery.decode_object', { fn: decodeObject });
