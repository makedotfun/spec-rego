// L066-json-marshal-options: json.marshal_with_options (DESIGN.md "Leaves"): OPA v1.23.0's encoding of a value
// under an options object. The indent defaults to a tab and the prefix to nothing; naming a prefix or an indent
// asks for pretty printing unless "pretty" itself is given, and an explicit "pretty": false wins over both, giving
// the compact text json.marshal gives. Pretty text is Go's MarshalIndent form (each element on its own line,
// beginning with the prefix and one indent per level, ": " after a key, empty arrays and objects unbroken) with
// the prefix also before the first line, which MarshalIndent alone would leave bare. The value is encoded as
// json.marshal encodes it: numbers keep their written text, sets are arrays in set order, object keys become
// strings (a non-string key its own JSON text) sorted by code point, and strings take Go's HTML-safe escapes.

import { operandError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { textOf } from '../core/text.js';
import { compareStrings, isArray, isBoolean, isObject, isSet, isString, typeName } from '../core/value.js';

const NAME = 'json.marshal_with_options';
const HTML_UNSAFE = new Set(['<', '>', '&', '\u2028', '\u2029']);

function quote(s) {
  let out = '';
  for (const ch of JSON.stringify(s)) {
    out += HTML_UNSAFE.has(ch) ? `\\u${ch.codePointAt(0).toString(16).padStart(4, '0')}` : ch;
  }
  return out;
}

// The compact encoding of `v`, which a non-string object key becomes and pretty printing starts from.
function compact(v) {
  if (isString(v)) return quote(v);
  if (isArray(v) || isSet(v)) return `[${(isSet(v) ? v.values() : v).map(compact).join(',')}]`;
  if (isObject(v)) {
    const named = v.entries().map(([k, x]) => [isString(k) ? k : compact(k), x]);
    named.sort((a, b) => compareStrings(a[0], b[0]));
    return `{${named.map(([k, x]) => `${quote(k)}:${compact(x)}`).join(',')}}`;
  }
  if (v === null || isBoolean(v)) return String(v);
  return v.text;
}

// The pretty encoding of `v` at nesting `depth`: its first line carries no prefix or indent (the caller of a
// nested value writes those), every later line begins with the prefix and `depth` indents or more.
function pretty(v, prefix, indent, depth) {
  const pad = (d) => `\n${prefix}${indent.repeat(d)}`;
  if (isArray(v) || isSet(v)) {
    const items = isSet(v) ? v.values() : v;
    if (items.length === 0) return '[]';
    const lines = items.map((x) => pretty(x, prefix, indent, depth + 1));
    return `[${pad(depth + 1)}${lines.join(`,${pad(depth + 1)}`)}${pad(depth)}]`;
  }
  if (isObject(v)) {
    if (v.size === 0) return '{}';
    const named = v.entries().map(([k, x]) => [isString(k) ? k : compact(k), x]);
    named.sort((a, b) => compareStrings(a[0], b[0]));
    const lines = named.map(([k, x]) => `${quote(k)}: ${pretty(x, prefix, indent, depth + 1)}`);
    return `{${pad(depth + 1)}${lines.join(`,${pad(depth + 1)}`)}${pad(depth)}}`;
  }
  return compact(v);
}

// The options of operand 2, read in key order as OPA reads them, so the first bad key is the one reported and
// its index is its place in that order. An unknown key, a non-string key and a value of the wrong type are each
// refused in OPA's words.
function readOptions(options) {
  if (!isObject(options)) throw operandTypeError(NAME, 2, options, 'object');
  let prefix = '';
  let indent = '\t';
  let implicit = false;
  let explicit;
  options.entries().forEach(([key, value], idx) => {
    if (!isString(key)) {
      const why = `operand ${idx} must be string but got ${typeName(key)}`;
      throw operandError(NAME, 2, `failed to stringify key ${textOf(key)} at index ${idx}: ${why}`);
    }
    if (key === 'prefix' || key === 'indent') {
      if (!isString(value)) {
        const why = `operand ${idx} must be string but got ${typeName(value)}`;
        throw operandError(NAME, 2, `key ${key} failed cast to string: ${why}`);
      }
      if (key === 'prefix') prefix = value;
      else indent = value;
      implicit = true;
    } else if (key === 'pretty') {
      if (!isBoolean(value)) throw operandError(NAME, 2, 'key pretty failed cast to bool');
      explicit = value;
    } else {
      throw operandError(NAME, 2, `object contained unknown key ${key}`);
    }
  });
  return { prefix, indent, pretty: explicit ?? implicit };
}

defineBuiltin(NAME, {
  fn: ([value, options]) => {
    const { prefix, indent, pretty: wantPretty } = readOptions(options);
    return wantPretty ? prefix + pretty(value, prefix, indent, 0) : compact(value);
  },
});
