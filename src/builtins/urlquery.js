// L071-urlquery: UTF-8 form encoding, ordered repeated values and Go-style decoding errors.
import { builtinError, operandError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { quote, textOf } from '../core/text.js';
import { arrayOf, compareStrings, isArray, isObject, isSet, isString, objectOf } from '../core/value.js';

const ENCODE = 'urlquery.encode';
const DECODE = 'urlquery.decode';
const ENCODE_OBJECT = 'urlquery.encode_object';
const DECODE_OBJECT = 'urlquery.decode_object';
const hex = (byte) => byte.toString(16).padStart(2, '0');

function escapeQuery(text) {
  return encodeURIComponent(text.toWellFormed())
    .replace(/[!'()*]/g, (ch) => '%' + hex(ch.charCodeAt(0)).toUpperCase())
    .replace(/%20/g, '+');
}

// Represent both escaped and literal input as bytes so keys that decode to the same bytes share a bucket.
function literalBytes(text) {
  return Array.from(encodeURIComponent(text.toWellFormed()).matchAll(/%([\da-f]{2})|([^%])/gi),
    (m) => m[1] === undefined ? m[2].charCodeAt(0) : parseInt(m[1], 16));
}

function runeAt(bytes, i) {
  const lead = bytes[i];
  if (lead < 0x80) return [String.fromCharCode(lead), 1];
  const size = lead >= 0xc2 && lead <= 0xdf ? 2 : lead >= 0xe0 && lead <= 0xef ? 3 :
    lead >= 0xf0 && lead <= 0xf4 ? 4 : 0;
  if (size !== 0 && i + size <= bytes.length) {
    const escaped = bytes.slice(i, i + size).map((byte) => '%' + hex(byte)).join('');
    try { return [decodeURIComponent(escaped), size]; } catch { /* One invalid byte is consumed below. */ }
  }
  return [null, 1];
}

function decodeBytes(bytes, quoted = false) {
  let out = '';
  for (let i = 0; i < bytes.length;) {
    const [rune, size] = runeAt(bytes, i);
    out += rune === null ? (quoted ? '\\x' + hex(bytes[i]) : '\ufffd') : quoted ? quote(rune).slice(1, -1) : rune;
    i += size;
  }
  return quoted ? '"' + out + '"' : out;
}

function unescapeQuery(text) {
  const bytes = literalBytes(text);
  const output = [];
  for (let i = 0; i < bytes.length; i += 1) {
    const b = bytes[i];
    if (b === 0x25) {
      const pair = String.fromCharCode(...bytes.slice(i + 1, i + 3));
      if (!/^[0-9a-f]{2}$/i.test(pair)) {
        return { error: 'invalid URL escape ' + decodeBytes(bytes.slice(i, i + 3), true) };
      }
      output.push(parseInt(pair, 16));
      i += 2;
    } else {
      output.push(b === 0x2b ? 0x20 : b);
    }
  }
  return { bytes: output };
}

function decode([value]) {
  const part = unescapeQuery(operandOf(DECODE, 1, value, 'string'));
  if (part.error) throw builtinError(DECODE, part.error);
  return decodeBytes(part.bytes);
}

function valuesOf(value) {
  const items = isString(value) ? [value] : isSet(value) ? value.values() : isArray(value) ? value : null;
  if (items === null || !items.every(isString)) {
    throw operandError(ENCODE_OBJECT, 1, 'values must be string, array[string], or set[string]');
  }
  return items;
}

// OPA converts non-string object keys to compact JSON, not Rego source text.
function jsonString(value) {
  return JSON.stringify(value).replace(/[<>&\u2028\u2029]/g, (ch) =>
    '\\u' + ch.charCodeAt(0).toString(16).padStart(4, '0'));
}

function jsonKey(value) {
  if (isString(value)) return jsonString(value);
  if (isArray(value) || isSet(value)) {
    return '[' + (isSet(value) ? value.values() : value).map(jsonKey).join(',') + ']';
  }
  if (isObject(value)) {
    const fields = new Map();
    for (const [key, val] of value.entries()) {
      fields.set(isString(key) ? key : jsonKey(key), val);
    }
    return '{' + [...fields.keys()].sort(compareStrings).map((key) =>
      jsonString(key) + ':' + jsonKey(fields.get(key))).join(',') + '}';
  }
  return textOf(value);
}

function encodeObject([value]) {
  const entries = new Map();
  for (const [key, val] of operandOf(ENCODE_OBJECT, 1, value, 'object').entries()) {
    entries.set(isString(key) ? key : jsonKey(key), val);
  }
  return [...entries.keys()].sort(compareStrings).flatMap((key) => {
    const name = escapeQuery(key);
    return valuesOf(entries.get(key)).map((v) => name + '=' + escapeQuery(v));
  }).join('&');
}

function decodePair(part) {
  const eq = part.indexOf('=');
  const key = unescapeQuery(eq === -1 ? part : part.slice(0, eq));
  if (key.error) return key;
  const val = unescapeQuery(eq === -1 ? '' : part.slice(eq + 1));
  return val.error ? val : { key: key.bytes, value: decodeBytes(val.bytes) };
}

function decodeObject([value]) {
  const fields = new Map();
  let error;
  for (const part of operandOf(DECODE_OBJECT, 1, value, 'string').split('&')) {
    if (part.includes(';')) error = 'invalid semicolon separator in query';
    else if (part !== '') {
      const entry = decodePair(part);
      if (entry.error) error ??= entry.error;
      else {
        const id = entry.key.map(hex).join('');
        if (!fields.has(id)) fields.set(id, { key: entry.key, values: [] });
        fields.get(id).values.push(entry.value);
      }
    }
  }
  if (error !== undefined) throw builtinError(DECODE_OBJECT, error);
  return objectOf([...fields.keys()].sort().map((id) => {
    const field = fields.get(id);
    return [decodeBytes(field.key), arrayOf(field.values)];
  }));
}

defineBuiltin(ENCODE, { fn: ([value]) => escapeQuery(operandOf(ENCODE, 1, value, 'string')) });
defineBuiltin(DECODE, { fn: decode });
defineBuiltin(ENCODE_OBJECT, { fn: encodeObject });
defineBuiltin(DECODE_OBJECT, { fn: decodeObject });
