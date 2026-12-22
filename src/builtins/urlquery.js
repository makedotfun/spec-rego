// L071-urlquery: urlquery.encode, .decode, .encode_object, .decode_object (Go's net/url). Its row is in DESIGN.md
// "Leaves". Semantics are OPA v1.23.0's: Go's url.QueryEscape, url.QueryUnescape, url.Values.Encode and
// url.ParseQuery over the UTF-8 bytes of the Rego string. A space is `+`, the unreserved bytes [A-Za-z0-9-_.~]
// stand, every other byte is %XX with uppercase hex; decode turns `+` into a space and %XX into its byte, and the
// bytes read as a Go string (invalid UTF-8 bytes become U+FFFD, as Go's JSON output writes them). A bad escape is
// the eval_builtin_error `invalid URL escape "%..."` (the bytes from the `%`, at most three). encode_object takes an
// object whose keys are turned into JSON text when they are not strings (as ast.JSON does) and whose values are a
// string, an array of strings or a set of strings, and writes Go's Values.Encode: keys in byte order, each value
// escaped and joined `k=v&k=v`. decode_object is ParseQuery: parts split on `&`, empty parts skipped, a part with no
// `=` is a key with "", repeated keys gather into one array in order; a `;` in a part or a bad escape is the
// builtin error, with Go's error precedence.

import { builtinError, operandError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { quote } from '../core/text.js';
import { arrayOf, compareStrings, isArray, isNumber, isObject, isSet, objectOf } from '../core/value.js';

const HEX = '0123456789ABCDEF';
const ENCODE_ERR = 'values must be string, array[string], or set[string]';

function utf8Bytes(text) {
  const bytes = [];
  for (let i = 0; i < text.length; i += 1) {
    let cp = text.codePointAt(i);
    if (cp > 0xffff) i += 1;
    if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
    if (cp < 0x80) bytes.push(cp);
    else if (cp < 0x800) bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    else {
      bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    }
  }
  return bytes;
}

const cont = (b) => b >= 0x80 && b <= 0xbf;

function decodeTwo(bytes, i) {
  const b = bytes[i];
  if (i + 1 >= bytes.length || !cont(bytes[i + 1])) return null;
  return [((b & 0x1f) << 6) | (bytes[i + 1] & 0x3f), 2];
}

function decodeThree(bytes, i) {
  const b = bytes[i];
  if (i + 2 >= bytes.length || !cont(bytes[i + 1]) || !cont(bytes[i + 2])) return null;
  const b1 = bytes[i + 1];
  if (b === 0xe0 && b1 < 0xa0) return null;
  if (b === 0xed && b1 > 0x9f) return null;
  return [((b & 0x0f) << 12) | ((b1 & 0x3f) << 6) | (bytes[i + 2] & 0x3f), 3];
}

function decodeFour(bytes, i) {
  const b = bytes[i];
  if (i + 3 >= bytes.length || !cont(bytes[i + 1]) || !cont(bytes[i + 2]) || !cont(bytes[i + 3])) return null;
  const b1 = bytes[i + 1];
  if (b === 0xf0 && b1 < 0x90) return null;
  if (b === 0xf4 && b1 > 0x8f) return null;
  const cp = ((b & 0x07) << 18) | ((b1 & 0x3f) << 12) | ((bytes[i + 2] & 0x3f) << 6) | (bytes[i + 3] & 0x3f);
  return [cp, 4];
}

/** One Go utf8.DecodeRune of bytes at i: [code point, width], or null for an invalid sequence. */
function decodeOne(bytes, i) {
  const b = bytes[i];
  if (b < 0x80) return [b, 1];
  if (b < 0xc2) return null;
  if (b < 0xe0) return decodeTwo(bytes, i);
  if (b < 0xf0) return decodeThree(bytes, i);
  if (b <= 0xf4) return decodeFour(bytes, i);
  return null;
}

/** The Go string of bytes as its JSON output writes it: valid UTF-8 decoded, each invalid byte U+FFFD. */
function decodeUtf8(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length;) {
    const one = decodeOne(bytes, i);
    if (one === null) {
      out += '\ufffd';
      i += 1;
    } else {
      out += String.fromCodePoint(one[0]);
      i += one[1];
    }
  }
  return out;
}

function hexValue(byte) {
  if (byte >= 0x30 && byte <= 0x39) return byte - 0x30;
  if (byte >= 0x41 && byte <= 0x46) return byte - 0x41 + 10;
  if (byte >= 0x61 && byte <= 0x66) return byte - 0x61 + 10;
  return -1;
}

function hex2(code) {
  return HEX[code >> 4] + HEX[code & 0x0f];
}

/** Go strconv.Quote(string(bytes)) as EscapeError prints it: invalid UTF-8 bytes are \\xNN (lowercase hex). */
function quoteBytes(bytes) {
  let out = '"';
  for (let i = 0; i < bytes.length;) {
    const one = decodeOne(bytes, i);
    if (one === null) {
      out += `\\x${bytes[i].toString(16).padStart(2, '0')}`;
      i += 1;
    } else {
      out += quote(String.fromCodePoint(one[0])).slice(1, -1);
      i += one[1];
    }
  }
  return `${out}"`;
}

/** Go QueryUnescape over bytes: {bytes} or {error} with the EscapeError text. */
function unescapeBytes(bytes) {
  const out = [];
  for (let i = 0; i < bytes.length; i += 1) {
    const b = bytes[i];
    if (b === 0x2b) out.push(0x20);
    else if (b === 0x25) {
      const hi = i + 1 < bytes.length ? hexValue(bytes[i + 1]) : -1;
      const lo = i + 2 < bytes.length ? hexValue(bytes[i + 2]) : -1;
      if (hi < 0 || lo < 0) return { error: `invalid URL escape ${quoteBytes(bytes.slice(i, i + 3))}` };
      out.push(hi * 16 + lo);
      i += 2;
    } else out.push(b);
  }
  return { bytes: out };
}

function queryEscape(text) {
  let out = '';
  for (const b of utf8Bytes(text)) {
    if (b === 0x20) out += '+';
    else if (b === 0x2d || b === 0x2e || b === 0x5f || b === 0x7e
      || (b >= 0x30 && b <= 0x39) || (b >= 0x41 && b <= 0x5a) || (b >= 0x61 && b <= 0x7a)) out += String.fromCharCode(b);
    else out += `%${hex2(b)}`;
  }
  return out;
}

/** The unicode escape Go's encoding/json writes: lowercase hex, four digits. */
function u4(cp) {
  return `\\u${cp.toString(16).padStart(4, '0')}`;
}

/** Go encoding/json's text of a string (HTML-safe: < > & U+2028 U+2029 escaped). */
function jsonQuote(text) {
  let out = '"';
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if (ch === '"' || ch === '\\') out += `\\${ch}`;
    else if (ch === '\n') out += '\\n';
    else if (ch === '\r') out += '\\r';
    else if (ch === '\t') out += '\\t';
    else if (cp < 0x20) out += u4(cp);
    else if (ch === '<' || ch === '>' || ch === '&' || cp === 0x2028 || cp === 0x2029) out += u4(cp);
    else out += ch;
  }
  return `${out}"`;
}

function objectJsonText(value) {
  const byKey = new Map();
  for (const [k, v] of value.entries()) byKey.set(typeof k === 'string' ? k : jsonText(k), jsonText(v));
  return `{${[...byKey.keys()].sort(compareStrings).map((k) => `${jsonQuote(k)}:${byKey.get(k)}`).join(',')}}`;
}

/** OPA ast.JSON's text for a Rego value used as an object key (non-string keys become JSON text). */
function jsonText(value) {
  if (value === null) return 'null';
  if (value === true || value === false) return String(value);
  if (typeof value === 'string') return jsonQuote(value);
  if (isNumber(value)) return value.text;
  if (isArray(value)) return `[${value.map(jsonText).join(',')}]`;
  if (isSet(value)) return `[${[...value].map(jsonText).join(',')}]`;
  if (isObject(value)) return objectJsonText(value);
  return 'null';
}

function encode(name, [operand]) {
  return queryEscape(operandOf(name, 1, operand, 'string'));
}

function decode(name, [operand]) {
  const text = operandOf(name, 1, operand, 'string');
  const result = unescapeBytes(utf8Bytes(text));
  if (result.error !== undefined) throw builtinError(name, result.error);
  return decodeUtf8(result.bytes);
}

function encodeObject([operand]) {
  const name = 'urlquery.encode_object';
  operandOf(name, 1, operand, 'object');
  const byKey = new Map();
  for (const [rawKey, value] of operand.entries()) {
    const key = typeof rawKey === 'string' ? rawKey : jsonText(rawKey);
    if (typeof value === 'string') {
      byKey.set(key, [value]);
      continue;
    }
    if (!isArray(value) && !isSet(value)) throw operandError(name, 1, ENCODE_ERR);
    const values = [...value];
    if (values.some((v) => typeof v !== 'string')) throw operandError(name, 1, ENCODE_ERR);
    byKey.set(key, values);
  }
  const parts = [];
  for (const key of [...byKey.keys()].sort(compareStrings)) {
    const qk = queryEscape(key);
    for (const v of byKey.get(key)) parts.push(`${qk}=${queryEscape(v)}`);
  }
  return parts.join('&');
}

function splitOn(bytes, sep) {
  const parts = [];
  let start = 0;
  for (let i = 0; i < bytes.length; i += 1) {
    if (bytes[i] === sep) {
      parts.push(bytes.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(bytes.slice(start));
  return parts;
}

function decodeObject([operand]) {
  const name = 'urlquery.decode_object';
  const text = operandOf(name, 1, operand, 'string');
  const bytes = utf8Bytes(text);
  let amps = 0;
  for (const b of bytes) if (b === 0x26) amps += 1;
  if (amps + 1 > 10000) throw builtinError(name, 'number of URL query parameters exceeded limit');
  const gathered = new Map();
  let failure = null;
  for (const part of splitOn(bytes, 0x26)) {
    if (part.includes(0x3b)) {
      failure = 'invalid semicolon separator in query';
      continue;
    }
    if (part.length === 0) continue;
    const eq = part.indexOf(0x3d);
    const rawKey = eq < 0 ? part : part.slice(0, eq);
    const rawValue = eq < 0 ? [] : part.slice(eq + 1);
    const key = unescapeBytes(rawKey);
    if (key.error !== undefined) {
      if (failure === null) failure = key.error;
      continue;
    }
    const value = unescapeBytes(rawValue);
    if (value.error !== undefined) {
      if (failure === null) failure = value.error;
      continue;
    }
    const k = decodeUtf8(key.bytes);
    if (!gathered.has(k)) gathered.set(k, []);
    gathered.get(k).push(decodeUtf8(value.bytes));
  }
  if (failure !== null) throw builtinError(name, failure);
  return objectOf([...gathered.entries()].map(([k, vs]) => [k, arrayOf(vs)]));
}

defineBuiltin('urlquery.encode', { fn: (args) => encode('urlquery.encode', args) });
defineBuiltin('urlquery.decode', { fn: (args) => decode('urlquery.decode', args) });
defineBuiltin('urlquery.encode_object', { fn: encodeObject });
defineBuiltin('urlquery.decode_object', { fn: decodeObject });
