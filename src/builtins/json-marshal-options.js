// L066-json-marshal-options: json.marshal_with_options (DESIGN.md "Leaves"): json.marshal's Go encoding, pretty-printed
// when asked: prefix begins every line, indent repeats per depth (a tab unless given), and pretty:false (or no options
// at all) is the compact form. Giving indent or prefix alone turns pretty on. Unknown option keys are an eval_type_error.

import { CODES, regoError } from '../core/errors.js';
import { defineBuiltin } from '../core/registry.js';
import { compareStrings, isArray, isObject, isSet, isString } from '../core/value.js';

const HTML_UNSAFE = new Set(['<', '>', '&', '\u2028', '\u2029']);

function quote(s) {
  let out = '';
  for (const ch of JSON.stringify(s)) {
    out += HTML_UNSAFE.has(ch) ? `\\u${ch.codePointAt(0).toString(16).padStart(4, '0')}` : ch;
  }
  return out;
}

function compact(v) {
  if (isString(v)) return quote(v);
  if (isArray(v) || isSet(v)) return `[${(isSet(v) ? v.values() : v).map(compact).join(',')}]`;
  if (isObject(v)) {
    const named = v.entries().map(([k, x]) => [isString(k) ? k : compact(k), x]);
    named.sort((a, b) => compareStrings(a[0], b[0]));
    return `{${named.map(([k, x]) => `${quote(k)}:${compact(x)}`).join(',')}}`;
  }
  if (v === null || v === true || v === false) return String(v);
  return v.text;
}

function pretty(v, prefix, indent, depth) {
  const pad = prefix + indent.repeat(depth);
  const inner = prefix + indent.repeat(depth + 1);
  if (isArray(v) || isSet(v)) {
    const items = isSet(v) ? v.values() : v;
    if (items.length === 0) return '[]';
    return `[\n${items.map((x) => inner + pretty(x, prefix, indent, depth + 1)).join(',\n')}\n${pad}]`;
  }
  if (isObject(v)) {
    const named = v.entries().map(([k, x]) => [isString(k) ? k : compact(k), x]);
    named.sort((a, b) => compareStrings(a[0], b[0]));
    if (named.length === 0) return '{}';
    return `{\n${named.map(([k, x]) => `${inner}${quote(k)}: ${pretty(x, prefix, indent, depth + 1)}`).join(',\n')}\n${pad}}`;
  }
  return compact(v);
}

function marshalWithOptions([x, options]) {
  let prefix = '';
  let indent = '\t';
  let prettyOpt;
  let given = false;
  for (const [k, v] of options.entries()) {
    if (k === 'prefix') { prefix = v; given = true; }
    else if (k === 'indent') { indent = v; given = true; }
    else if (k === 'pretty') prettyOpt = v;
    else throw regoError(CODES.evalType,
      `json.marshal_with_options: object contained unknown key ${isString(k) ? `"${k}"` : compact(k)}`);
  }
  const on = prettyOpt === undefined ? given : prettyOpt;
  return on ? prefix + pretty(x, prefix, indent, 0) : compact(x);
}

defineBuiltin('json.marshal_with_options', { fn: marshalWithOptions });
