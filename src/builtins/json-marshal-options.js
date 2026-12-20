// L066-json-marshal-options: json.marshal_with_options (DESIGN.md "Leaves"): json.marshal's Go encoding of a
// value, formatted as OPA v1.23.0 formats it. The options object may hold `pretty` (a boolean), `prefix` and
// `indent` (strings, default "" and "\t"); pretty defaults to true when prefix or indent is declared and to
// false otherwise, and a false pretty ignores both, answering exactly as json.marshal does. Pretty output is
// Go's MarshalIndent with the prefix also before the first line, as OPA gives it: every element on its own
// line, `"key": value` in objects, empty arrays and objects unbroken. An unknown option key is refused in
// OPA's words. Numbers keep their written text, sets are arrays in set order, object keys become strings
// sorted by code point, and strings escape as Go's HTML-safe encoder does, all as in L065-json-marshal.

import { operandError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { compareStrings, isArray, isBoolean, isObject, isSet, isString } from '../core/value.js';

const NAME = 'json.marshal_with_options';
const HTML_UNSAFE = new Set(['<', '>', '&', '\u2028', '\u2029']);

function quote(s) {
  let out = '';
  for (const ch of JSON.stringify(s)) {
    out += HTML_UNSAFE.has(ch) ? `\\u${ch.codePointAt(0).toString(16).padStart(4, '0')}` : ch;
  }
  return out;
}

// The entries of an object as [name, value] pairs, names sorted by code point: a non-string key's name is
// its own compact JSON text.
function namedEntries(v, fmt) {
  const named = v.entries().map(([k, x]) => [isString(k) ? k : encode(k, 0, fmt, false), x]);
  named.sort((a, b) => compareStrings(a[0], b[0]));
  return named;
}

function encode(v, depth, fmt, pretty) {
  if (isString(v)) return quote(v);
  if (isArray(v) || isSet(v)) {
    const items = isSet(v) ? v.values() : v;
    if (!pretty || items.length === 0) return `[${items.map((x) => encode(x, depth, fmt, pretty)).join(',')}]`;
    const pad = fmt.prefix + fmt.indent.repeat(depth + 1);
    const close = fmt.prefix + fmt.indent.repeat(depth);
    const body = items.map((x) => pad + encode(x, depth + 1, fmt, pretty)).join(',\n');
    return `[\n${body}\n${close}]`;
  }
  if (isObject(v)) {
    const named = namedEntries(v, fmt);
    if (!pretty || named.length === 0) {
      return `{${named.map(([k, x]) => `${quote(k)}:${encode(x, depth, fmt, pretty)}`).join(',')}}`;
    }
    const pad = fmt.prefix + fmt.indent.repeat(depth + 1);
    const close = fmt.prefix + fmt.indent.repeat(depth);
    const body = named.map(([k, x]) => `${pad}${quote(k)}: ${encode(x, depth + 1, fmt, pretty)}`).join(',\n');
    return `{\n${body}\n${close}}`;
  }
  if (v === null || isBoolean(v)) return String(v);
  return v.text;
}

function optionsOf(opts) {
  operandOf(NAME, 2, opts, 'object');
  const fmt = { prefix: '', indent: '\t' };
  let pretty;
  for (const [k, x] of opts.entries()) {
    if (k === 'pretty') {
      if (!isBoolean(x)) throw operandError(NAME, 2, 'object key "pretty" must be boolean');
      pretty = x;
    } else if (k === 'prefix' || k === 'indent') {
      if (!isString(x)) throw operandError(NAME, 2, `object key "${k}" must be string`);
      fmt[k] = x;
    } else {
      const shown = isString(k) ? JSON.stringify(k) : encode(k, 0, fmt, false);
      throw operandError(NAME, 2, `object contained unknown key ${shown}`);
    }
  }
  if (pretty === undefined) pretty = opts.has('prefix') || opts.has('indent');
  return { fmt, pretty };
}

defineBuiltin(NAME, {
  fn: ([x, opts]) => {
    const { fmt, pretty } = optionsOf(opts);
    return pretty ? fmt.prefix + encode(x, 0, fmt, true) : encode(x, 0, fmt, false);
  },
});
