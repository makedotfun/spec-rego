// L066-json-marshal-options: json.marshal_with_options. Its row is in
// DESIGN.md "Leaves".
//
// OPA v1.23.0's json.marshal_with_options(x, options): the JSON text of x,
// compact unless the options ask for Go's MarshalIndent layout. The options
// object may hold "pretty" (boolean), "prefix" (string) and "indent"
// (string); any other key is an operand type error. Pretty printing is on
// when "pretty" is true, and also when "prefix" or "indent" is given without
// "pretty" saying otherwise; "pretty": false wins over both and the answer
// is compact with no prefix. The defaults are prefix "" and indent "\t".
// The prefix begins every line, the first one included.
//
// The value encoding is json.marshal's (L065): numbers keep their written
// text, a set is an array in set order, an object's keys become strings (a
// non-string key becomes its own compact JSON text) sorted by code point,
// and strings take Go's HTML-safe escaping (<, >, &, U+2028, U+2029).

import { operandError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { compareStrings, isArray, isBoolean, isObject, isSet, isString, typeName } from '../core/value.js';

const NAME = 'json.marshal_with_options';

// Go's encoding/json escapes these inside strings even though JSON does not
// require it; JSON.stringify leaves them alone, so patch them afterwards.
// They can only occur inside a string literal of the stringified text.
const GO_ESCAPES = { '<': '\\u003c', '>': '\\u003e', '&': '\\u0026', '\u2028': '\\u2028', '\u2029': '\\u2029' };

function quote(text) {
  return JSON.stringify(text).replace(/[<>&\u2028\u2029]/g, (ch) => GO_ESCAPES[ch]);
}

// An object's entries as [keyText, value] pairs, keyText sorted by code
// point. Two keys that stringify alike both stand, in entry order.
function namedEntries(object) {
  const named = object.entries().map(([key, value]) => [isString(key) ? key : compact(key), value]);
  named.sort((a, b) => compareStrings(a[0], b[0]));
  return named;
}

function compact(value) {
  if (isString(value)) return quote(value);
  if (isArray(value) || isSet(value)) {
    const items = isSet(value) ? value.values() : value;
    return `[${items.map(compact).join(',')}]`;
  }
  if (isObject(value)) {
    return `{${namedEntries(value).map(([key, v]) => `${quote(key)}:${compact(v)}`).join(',')}}`;
  }
  if (value === null || isBoolean(value)) return String(value);
  return value.text; // a RegoNumber keeps its written text
}

// Go's MarshalIndent layout: one element per line, prefix at the start of
// every line after the first (the caller adds it to the first), indent
// repeated per nesting level, ": " after an object key, and empty arrays
// and objects left as [] and {}.
function indented(value, prefix, indent, depth) {
  const pad = prefix + indent.repeat(depth);
  const innerPad = prefix + indent.repeat(depth + 1);
  if (isArray(value) || isSet(value)) {
    const items = isSet(value) ? value.values() : value;
    if (items.length === 0) return '[]';
    const lines = items.map((item) => innerPad + indented(item, prefix, indent, depth + 1));
    return `[\n${lines.join(',\n')}\n${pad}]`;
  }
  if (isObject(value)) {
    const named = namedEntries(value);
    if (named.length === 0) return '{}';
    const lines = named.map(
      ([key, v]) => `${innerPad}${quote(key)}: ${indented(v, prefix, indent, depth + 1)}`,
    );
    return `{\n${lines.join(',\n')}\n${pad}}`;
  }
  return compact(value);
}

function keyText(key) {
  return isString(key) ? quote(key) : compact(key);
}

// Read the options object into {pretty, prefix, indent}, refusing unknown
// keys and values of the wrong type as operand type errors on operand 2.
function readOptions(options) {
  operandOf(NAME, 2, options, 'object');
  const seen = {};
  for (const [key, value] of options.entries()) {
    if (!isString(key) || !['pretty', 'prefix', 'indent'].includes(key)) {
      throw operandError(NAME, 2, `object contained unknown key ${keyText(key)}`);
    }
    const want = key === 'pretty' ? 'boolean' : 'string';
    if (typeName(value) !== want) {
      throw operandError(NAME, 2, `object contained key ${quote(key)} with value of type ${typeName(value)}, expected ${want}`);
    }
    seen[key] = value;
  }
  const pretty = seen.pretty ?? ('prefix' in seen || 'indent' in seen);
  return { pretty, prefix: seen.prefix ?? '', indent: seen.indent ?? '\t' };
}

/** json.marshal_with_options over Rego values: the JSON text of `value`. */
export function marshalWithOptions(value, options) {
  const { pretty, prefix, indent } = readOptions(options);
  if (!pretty) return compact(value);
  return prefix + indented(value, prefix, indent, 0);
}

defineBuiltin(NAME, { fn: ([value, options]) => marshalWithOptions(value, options) });
