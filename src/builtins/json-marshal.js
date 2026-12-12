// L065-json-marshal: json.marshal, Go's encoding/json of a value: object keys in compare order (a non-string
// key is the JSON text of the key), a set an array in compare order, numbers as their text, and Go's string
// escaping (HTML escaping on: <, > and & are \u003c and kin, as are U+2028 and U+2029).

import { RegoNumber } from '../core/number.js';
import { defineBuiltin } from '../core/registry.js';
import { RegoObject, RegoSet } from '../core/value.js';

const SHORT = { 8: '\\b', 9: '\\t', 10: '\\n', 12: '\\f', 13: '\\r', 34: '\\"', 92: '\\\\' };

function escapeString(s) {
  let out = '"';
  for (const ch of s) {
    const cp = ch.codePointAt(0);
    if (SHORT[cp] !== undefined) out += SHORT[cp];
    else if (cp < 0x20 || cp === 0x3c || cp === 0x3e || cp === 0x26 || cp === 0x2028 || cp === 0x2029) {
      out += `\\u${cp.toString(16).padStart(4, '0')}`;
    } else if (cp >= 0xd800 && cp <= 0xdfff) out += '\\ufffd';
    else out += ch;
  }
  return `${out}"`;
}

/** marshal(value): the JSON text json.marshal writes for `value`. */
export function marshal(value) {
  if (value === null || value === true || value === false) return String(value);
  if (typeof value === 'string') return escapeString(value);
  if (value instanceof RegoNumber) return value.text;
  if (Array.isArray(value)) return `[${value.map(marshal).join(',')}]`;
  if (value instanceof RegoSet) return `[${value.values().map(marshal).join(',')}]`;
  if (value instanceof RegoObject) {
    const pairs = value.entries().map(([k, v]) => `${escapeString(typeof k === 'string' ? k : marshal(k))}:${marshal(v)}`);
    return `{${pairs.join(',')}}`;
  }
  return String(value);
}

defineBuiltin('json.marshal', { fn: ([value]) => marshal(value) });
