// L071-urlquery: urlquery.encode, .decode, .encode_object, .decode_object (Go's net/url).
// Its row is in DESIGN.md "Leaves".
//
// OPA v1.23.0 topdown/encoding.go over Go's net/url. encode is QueryEscape: unreserved
// [A-Za-z0-9-_.~] stand, a space becomes "+", every other UTF-8 byte %XX in upper hex.
// decode is QueryUnescape ("+" is a space), failing eval_builtin_error
// `invalid URL escape "<text>"` with up to three characters from the bad "%", quoted as
// Go's strconv.Quote quotes them; decoded bytes are read as Go reads UTF-8, each invalid
// byte becoming U+FFFD. encode_object first converts the operand as ast.JSON does, so a
// non-string key becomes its Go JSON text (HTML escapes and all, a set an array, two keys
// with one JSON text colliding with the later in key order standing) and a set value an
// array of its elements in value order; a value that is then no string and no array of
// strings is eval_type_error `operand 1 values must be string, array[string], or
// set[string]`, a non-object operand the usual operand type error. The pairs print as
// url.Values.Encode: keys in byte order, each value its own key=value, an empty array
// value contributing nothing. decode_object is url.ParseQuery: "&" separates, a part
// holding ";" is skipped and its `invalid semicolon separator in query` error overwrites
// any earlier escape error (a later escape error never overwrites), empty parts are
// skipped, a part without "=" has the empty value; any error is eval_builtin_error, else
// an object of each key to its values in order.

import { builtinError, operandError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, compareStrings, isArray, isSet, objectOf, typeName } from '../core/value.js';

const HEX = '0123456789ABCDEF';
const UNRESERVED = /^[A-Za-z0-9\-_.~]$/;

// The UTF-8 bytes of `text`, a lone surrogate reading as U+FFFD as Go's range does.
function bytesOf(text) {
  const bytes = [];
  for (let i = 0; i < text.length; i += 1) {
    let cp = text.codePointAt(i);
    if (cp > 0xffff) i += 1;
    if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
    if (cp < 0x80) bytes.push(cp);
    else if (cp < 0x800) bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) {
      bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    } else {
      bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    }
  }
  return bytes;
}

// `bytes` as a string under Go's UTF-8 reading: a valid sequence is its code point,
// anything else one U+FFFD per byte.
function textOf(bytes) {
  let out = '';
  let i = 0;
  while (i < bytes.length) {
    const lead = bytes[i];
    const width = lead < 0x80 ? 1 : lead < 0xc2 ? 0 : lead < 0xe0 ? 2 : lead < 0xf0 ? 3
      : lead < 0xf5 ? 4 : 0;
    let cp = width === 0 ? -1 : lead & [0, 0x7f, 0x1f, 0x0f, 0x07][width];
    for (let j = 1; cp >= 0 && j < width; j += 1) {
      const cont = bytes[i + j];
      if (cont === undefined || (cont & 0xc0) !== 0x80) cp = -1;
      else cp = (cp << 6) | (cont & 0x3f);
    }
    const floor = [0, 0, 0x80, 0x800, 0x10000][width];
    if (cp < floor || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
      out += '�';
      i += 1;
    } else {
      out += String.fromCodePoint(cp);
      i += width;
    }
  }
  return out;
}

function queryEscape(text) {
  let out = '';
  for (const byte of bytesOf(text)) {
    const ch = String.fromCharCode(byte);
    if (UNRESERVED.test(ch)) out += ch;
    else if (byte === 0x20) out += '+';
    else out += `%${HEX[byte >> 4]}${HEX[byte & 15]}`;
  }
  return out;
}

// Go's strconv.Quote, for the short text an EscapeError carries.
function goQuote(text) {
  let out = '"';
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if (ch === '"' || ch === '\\') out += `\\${ch}`;
    else if (ch === '\n') out += '\\n';
    else if (ch === '\r') out += '\\r';
    else if (ch === '\t') out += '\\t';
    else if (cp < 0x20 || cp === 0x7f) out += `\\x${cp.toString(16).padStart(2, '0')}`;
    else if (cp >= 0xd800 && cp <= 0xdfff) out += '\\ufffd';
    else if (cp === 0x2028 || cp === 0x2029) out += `\\u${cp.toString(16)}`;
    else out += ch;
  }
  return `${out}"`;
}

const hexValue = (ch) => (ch === undefined ? -1 : '0123456789abcdef'.indexOf(ch.toLowerCase()));

// QueryUnescape: the decoded text, or the EscapeError message.
function queryUnescape(text) {
  const bytes = [];
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '+') {
      bytes.push(0x20);
      i += 1;
    } else if (ch === '%') {
      const hi = hexValue(text[i + 1]);
      const lo = hexValue(text[i + 2]);
      if (hi < 0 || lo < 0) return { error: `invalid URL escape ${goQuote(text.slice(i, i + 3))}` };
      bytes.push((hi << 4) | lo);
      i += 3;
    } else {
      const cp = text.codePointAt(i);
      const width = cp > 0xffff ? 2 : 1;
      bytes.push(...bytesOf(text.slice(i, i + width)));
      i += width;
    }
  }
  return { text: textOf(bytes) };
}

function unescapeOrThrow(name, text) {
  const result = queryUnescape(text);
  if (result.error !== undefined) throw builtinError(name, result.error);
  return result.text;
}

// Go's encoding/json text of the ast.JSON form of `value`, HTML escaping included: how a
// non-string object key reads after the conversion encode_object starts with.
function jsonText(value) {
  const type = typeName(value);
  if (type === 'null') return 'null';
  if (type === 'boolean') return value ? 'true' : 'false';
  if (type === 'number') return value.text;
  if (type === 'string') return jsonString(value);
  if (type === 'array') return `[${value.map(jsonText).join(',')}]`;
  if (type === 'set') return `[${value.values().map(jsonText).join(',')}]`;
  const pairs = value.entries()
    .map(([k, v]) => [typeof k === 'string' ? k : jsonText(k), v]);
  const byKey = new Map(pairs);
  return `{${[...byKey.keys()].sort(compareStrings)
    .map((k) => `${jsonString(k)}:${jsonText(byKey.get(k))}`).join(',')}}`;
}

function jsonString(text) {
  let out = '"';
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if (ch === '"' || ch === '\\') out += `\\${ch}`;
    else if (ch === '\n') out += '\\n';
    else if (ch === '\r') out += '\\r';
    else if (ch === '\t') out += '\\t';
    else if (ch === '<' || ch === '>' || ch === '&') out += `\\u00${cp.toString(16)}`;
    else if (cp < 0x20) out += `\\u${cp.toString(16).padStart(4, '0')}`;
    else if (cp >= 0xd800 && cp <= 0xdfff) out += '\\ufffd';
    else if (cp === 0x2028 || cp === 0x2029) out += `\\u${cp.toString(16)}`;
    else out += ch;
  }
  return `${out}"`;
}

const VALUES_ERR = 'values must be string, array[string], or set[string]';

function encodeObject(object) {
  const byKey = new Map();
  for (const [key, value] of object.entries()) {
    byKey.set(typeof key === 'string' ? key : jsonText(key), value);
  }
  const parts = [];
  for (const key of [...byKey.keys()].sort(compareStrings)) {
    const value = byKey.get(key);
    const values = typeof value === 'string' ? [value]
      : isArray(value) ? value : isSet(value) ? value.values() : null;
    if (values === null || values.some((v) => typeof v !== 'string')) {
      throw operandError('urlquery.encode_object', 1, VALUES_ERR);
    }
    for (const v of values) parts.push(`${queryEscape(key)}=${queryEscape(v)}`);
  }
  return parts.join('&');
}

function decodeObject(query) {
  let error = null;
  const byKey = new Map();
  for (const part of query.split('&')) {
    if (part.includes(';')) {
      error = 'invalid semicolon separator in query';
      continue;
    }
    if (part === '') continue;
    const eq = part.indexOf('=');
    const key = queryUnescape(eq < 0 ? part : part.slice(0, eq));
    const value = key.error === undefined
      ? queryUnescape(eq < 0 ? '' : part.slice(eq + 1)) : key;
    if (value.error !== undefined) {
      if (error === null) error = value.error;
      continue;
    }
    if (!byKey.has(key.text)) byKey.set(key.text, []);
    byKey.get(key.text).push(value.text);
  }
  if (error !== null) throw builtinError('urlquery.decode_object', error);
  return objectOf([...byKey].map(([k, vs]) => [k, arrayOf(vs)]));
}

defineBuiltin('urlquery.encode', {
  fn: ([v]) => queryEscape(operandOf('urlquery.encode', 1, v, 'string')),
});

defineBuiltin('urlquery.decode', {
  fn: ([v]) => unescapeOrThrow('urlquery.decode', operandOf('urlquery.decode', 1, v, 'string')),
});

defineBuiltin('urlquery.encode_object', {
  fn: ([v]) => encodeObject(operandOf('urlquery.encode_object', 1, v, 'object')),
});

defineBuiltin('urlquery.decode_object', {
  fn: ([v]) => decodeObject(operandOf('urlquery.decode_object', 1, v, 'string')),
});
