// L066-json-marshal-options: json.marshal_with_options (DESIGN.md "Leaves"): json.marshal's encoding, pretty-printed
// the way Go's json.MarshalIndent does when the options ask for it. Options is an object with only the keys
// "prefix" and "indent" (strings) and "pretty" (boolean); any other key is an eval_type_error. Giving a prefix or
// an indent turns pretty on unless "pretty" is explicitly false, which gives the compact encoding and ignores both.
// Pretty defaults to a tab indent; each line after the first starts with the prefix then one indent per depth, and
// the prefix also precedes the first line. Empty arrays and objects stay compact on one line. Strings are escaped
// the way Go's encoding/json escapes them, and object keys that stringify to the same name collapse to one entry,
// as they do in the map[string]any OPA marshals.

import { operandError, operandOf, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { textOf } from '../core/text.js';
import { compareStrings, isArray, isObject, isSet, isString } from '../core/value.js';

const NAME = 'json.marshal_with_options';
const SHORT_ESCAPES = new Map([[34, '\\"'], [92, '\\\\'], [10, '\\n'], [13, '\\r'], [9, '\\t']]);

// Go's encoding/json string quoting: only \n, \r and \t get short escapes (so U+0008 and U+000C become
// \u0008 and \u000c, never \b or \f), <, >, &, U+2028 and U+2029 become \uXXXX, other controls \u00XX,
// and a lone surrogate becomes the replacement character.
function quote(s) {
  let out = '"';
  for (const ch of s) {
    const cp = ch.codePointAt(0);
    if (SHORT_ESCAPES.has(cp)) out += SHORT_ESCAPES.get(cp);
    else if (cp < 0x20 || cp === 0x3c || cp === 0x3e || cp === 0x26 || cp === 0x2028 || cp === 0x2029) {
      out += `\\u${cp.toString(16).padStart(4, '0')}`;
    } else if (cp >= 0xd800 && cp <= 0xdfff) out += '\ufffd';
    else out += ch;
  }
  return `${out}"`;
}

function entriesOf(v) {
  const byName = new Map();
  for (const [k, x] of v.entries()) byName.set(isString(k) ? k : encode(k, null, 0), x);
  const named = [...byName.entries()];
  named.sort((a, b) => compareStrings(a[0], b[0]));
  return named;
}

// `pretty` is null for the compact encoding, else {prefix, indent}; depth counts nesting for the indent repeats.
function encode(v, pretty, depth) {
  if (isString(v)) return quote(v);
  if (isArray(v) || isSet(v)) {
    const items = isSet(v) ? v.values() : v;
    if (pretty === null || items.length === 0) return `[${items.map((x) => encode(x, pretty, depth + 1)).join(',')}]`;
    const pad = pretty.prefix + pretty.indent.repeat(depth + 1);
    const body = items.map((x) => pad + encode(x, pretty, depth + 1)).join(',\n');
    return `[\n${body}\n${pretty.prefix}${pretty.indent.repeat(depth)}]`;
  }
  if (isObject(v)) {
    const named = entriesOf(v);
    if (pretty === null || named.length === 0) {
      return `{${named.map(([k, x]) => `${quote(k)}:${encode(x, pretty, depth + 1)}`).join(',')}}`;
    }
    const pad = pretty.prefix + pretty.indent.repeat(depth + 1);
    const body = named.map(([k, x]) => `${pad}${quote(k)}: ${encode(x, pretty, depth + 1)}`).join(',\n');
    return `{\n${body}\n${pretty.prefix}${pretty.indent.repeat(depth)}}`;
  }
  if (v === null || v === true || v === false) return String(v);
  return v.text;
}

function parseOptions(options) {
  operandOf(NAME, 2, options, 'object');
  const parsed = {};
  for (const [k, x] of options.entries()) {
    if (k === 'prefix' || k === 'indent') {
      if (!isString(x)) throw operandTypeError(NAME, 2, x, 'string');
      parsed[k] = x;
    } else if (k === 'pretty') {
      if (x !== true && x !== false) throw operandTypeError(NAME, 2, x, 'boolean');
      parsed.pretty = x;
    } else {
      throw operandError(NAME, 2, `object contained unknown key ${textOf(k)}`);
    }
  }
  return parsed;
}

defineBuiltin(NAME, {
  fn: ([x, options]) => {
    const { prefix = '', indent = '\t', pretty } = parseOptions(options);
    const given = options.entries().some(([k]) => k === 'prefix' || k === 'indent');
    const on = pretty ?? given;
    return on ? prefix + encode(x, { prefix, indent }, 0) : encode(x, null, 0);
  },
});
