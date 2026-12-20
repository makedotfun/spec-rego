// L066-json-marshal-options: json.marshal_with_options(x, options) (DESIGN.md "Leaves"): the JSON text of x as OPA
// v1.23.0 writes it. Options may hold "pretty" (boolean), "prefix" and "indent" (strings) and nothing else. With no
// option at all, or "pretty": false, the text is compact and prefix/indent are ignored. Otherwise it is laid out the
// way Go's MarshalIndent lays it out: prefix begins every line, indent repeats once per nesting level (a tab when
// "indent" is absent), an empty array or object stays "[]"/"{}", and object entries read `"key": value`. Giving
// "prefix" or "indent" without "pretty" turns the layout on. Values encode as json.marshal encodes them: numbers
// keep their written text, sets are arrays in set order, object keys become strings (a non-string key its own JSON
// text, a later key in compare order winning a collision), sorted by code point, and strings take Go's HTML-safe
// escapes for <, >, &, U+2028 and U+2029.

import { operandError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { compareStrings, isArray, isObject, isSet, isString, typeName } from '../core/value.js';

const NAME = 'json.marshal_with_options';
const ESCAPES = new Map([
  ['<', '\\u003c'],
  ['>', '\\u003e'],
  ['&', '\\u0026'],
  ['\u2028', '\\u2028'],
  ['\u2029', '\\u2029'],
]);

function quoted(s) {
  const parts = ['"'];
  for (const ch of JSON.stringify(s).slice(1, -1)) parts.push(ESCAPES.get(ch) ?? ch);
  parts.push('"');
  return parts.join('');
}

function namedEntries(v, layout, depth) {
  const byName = new Map();
  for (const [k, x] of v.entries()) byName.set(isString(k) ? k : encode(k, null, 0), x);
  return [...byName.keys()]
    .sort(compareStrings)
    .map((name) => [quoted(name), encode(byName.get(name), layout, depth + 1)]);
}

function bracketed(open, close, items, layout, depth) {
  if (items.length === 0) return open + close;
  if (layout === null) return `${open}${items.join(',')}${close}`;
  const inner = layout.prefix + layout.indent.repeat(depth + 1);
  const outer = layout.prefix + layout.indent.repeat(depth);
  return `${open}\n${inner}${items.join(`,\n${inner}`)}\n${outer}${close}`;
}

function encode(v, layout, depth) {
  if (isString(v)) return quoted(v);
  if (isArray(v) || isSet(v)) {
    const items = (isSet(v) ? v.values() : v).map((x) => encode(x, layout, depth + 1));
    return bracketed('[', ']', items, layout, depth);
  }
  if (isObject(v)) {
    const colon = layout === null ? ':' : ': ';
    const items = namedEntries(v, layout, depth).map(([k, x]) => `${k}${colon}${x}`);
    return bracketed('{', '}', items, layout, depth);
  }
  if (v === null || v === true || v === false) return String(v);
  return v.text;
}

function stringOption(options, key) {
  const v = options.get(key);
  if (v === undefined) return undefined;
  if (!isString(v)) {
    const why = `key "${key}" failed cast to string: operand 0 must be string but got ${typeName(v)}`;
    throw operandError(NAME, 2, why);
  }
  return v;
}

function readOptions(options) {
  operandOf(NAME, 2, options, 'object');
  const indent = stringOption(options, 'indent');
  const prefix = stringOption(options, 'prefix');
  const pretty = options.get('pretty');
  if (pretty !== undefined && pretty !== true && pretty !== false) {
    throw operandError(NAME, 2, 'key "pretty" failed cast to bool');
  }
  for (const [k] of options.entries()) {
    if (k !== 'indent' && k !== 'prefix' && k !== 'pretty') {
      throw operandError(NAME, 2, `object contained unknown key ${quoted(String(k))}`);
    }
  }
  const laid = pretty ?? (indent !== undefined || prefix !== undefined);
  return laid ? { indent: indent ?? '\t', prefix: prefix ?? '' } : null;
}

defineBuiltin(NAME, {
  fn: ([x, options]) => {
    const layout = readOptions(options);
    return (layout === null ? '' : layout.prefix) + encode(x, layout, 0);
  },
});
