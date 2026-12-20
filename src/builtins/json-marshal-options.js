// L066-json-marshal-options: json.marshal_with_options (DESIGN.md "Leaves"): the JSON text of a value as OPA
// v1.23.0 gives it, compact like json.marshal unless the options pretty-print it Go's MarshalIndent way. The
// options object carries only "prefix" and "indent" strings and a "pretty" boolean: a prefix or an indent alone
// pretty-prints (the indent defaulting to a tab), an explicit "pretty" decides by itself, and the prefix heads
// every line, the first one included. Numbers keep their written text, sets are arrays in set order, object keys
// become strings (a non-string key its own JSON text) sorted by code point, and strings escape as Go's HTML-safe
// encoder does.

import { operandError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { textOf } from '../core/text.js';
import { compareStrings, isArray, isObject, isSet, isString, typeName } from '../core/value.js';

const NAME = 'json.marshal_with_options';

const SHORT_ESCAPES = new Map([
  ['"', '\\"'],
  ['\\', '\\\\'],
  ['\n', '\\n'],
  ['\r', '\\r'],
  ['\t', '\\t'],
  ['<', '\\u003c'],
  ['>', '\\u003e'],
  ['&', '\\u0026'],
  ['\u2028', '\\u2028'],
  ['\u2029', '\\u2029'],
]);

function quoteString(s) {
  const parts = ['"'];
  for (const ch of s) {
    const short = SHORT_ESCAPES.get(ch);
    if (short !== undefined) {
      parts.push(short);
      continue;
    }
    const cp = ch.codePointAt(0);
    parts.push(cp < 0x20 || (cp >= 0xd800 && cp <= 0xdfff) ? `\\u${cp.toString(16).padStart(4, '0')}` : ch);
  }
  parts.push('"');
  return parts.join('');
}

function scalarText(v) {
  if (isString(v)) return quoteString(v);
  return v === null || typeof v === 'boolean' ? String(v) : v.text;
}

function memberTexts(v, pad, depth) {
  if (isObject(v)) {
    const pairs = [];
    for (const [k, x] of v.entries()) pairs.push([isString(k) ? k : encode(k, null, 0), x]);
    pairs.sort((p, q) => compareStrings(p[0], q[0]));
    const colon = pad === null ? ':' : ': ';
    return pairs.map(([k, x]) => quoteString(k) + colon + encode(x, pad, depth + 1));
  }
  const items = isSet(v) ? v.values() : v;
  return items.map((x) => encode(x, pad, depth + 1));
}

function encode(v, pad, depth) {
  if (!isArray(v) && !isSet(v) && !isObject(v)) return scalarText(v);
  const open = isObject(v) ? '{' : '[';
  const close = isObject(v) ? '}' : ']';
  const members = memberTexts(v, pad, depth);
  if (members.length === 0) return open + close;
  if (pad === null) return `${open}${members.join(',')}${close}`;
  const lead = `\n${pad.prefix}${pad.indent.repeat(depth + 1)}`;
  const tail = `\n${pad.prefix}${pad.indent.repeat(depth)}`;
  return `${open}${lead}${members.join(`,${lead}`)}${tail}${close}`;
}

function readOptions(opts) {
  operandOf(NAME, 2, opts, 'object');
  let prefix = '';
  let indent = '\t';
  let implicit = false;
  let explicit = null;
  let idx = 0;
  for (const [k, val] of opts.entries()) {
    if (!isString(k)) {
      throw operandError(NAME, 2, `failed to stringify key ${textOf(k)} at index ${idx}: operand ${idx} must be string but got ${typeName(k)}`);
    }
    if (k === 'prefix' || k === 'indent') {
      if (!isString(val)) {
        throw operandError(NAME, 2, `key ${k} failed cast to string: operand ${idx} must be string but got ${typeName(val)}`);
      }
      if (k === 'prefix') prefix = val;
      else indent = val;
      implicit = true;
    } else if (k === 'pretty') {
      if (typeof val !== 'boolean') throw operandError(NAME, 2, 'key pretty failed cast to bool');
      explicit = val;
    } else {
      throw operandError(NAME, 2, `object contained unknown key ${textOf(k)}`);
    }
    idx++;
  }
  const pretty = explicit === null ? implicit : explicit;
  return pretty ? { prefix, indent } : null;
}

defineBuiltin(NAME, {
  fn: ([x, opts]) => {
    const pad = readOptions(opts);
    const text = encode(x, pad, 0);
    return pad === null ? text : pad.prefix + text;
  },
});
