// L065-json-marshal: json.marshal, Go's encoding/json encoding of a value (DESIGN.md "Leaves").
// OPA converts the value with ast.JSON first (a set becomes an array in sorted order, an object
// becomes a string-keyed map whose non-string keys are themselves JSON-encoded), then encodes it
// with Go's json.Marshal: map keys sorted, HTML characters escaped, a number's text kept as is.

import { InternalError } from '../core/errors.js';
import { RegoNumber } from '../core/number.js';
import { defineBuiltin } from '../core/registry.js';
import { RegoObject, RegoSet, compareStrings } from '../core/value.js';

const ESCAPES = {
  '"': '\\"',
  '\\': '\\\\',
  '\n': '\\n',
  '\r': '\\r',
  '\t': '\\t',
  '<': '\\u003c',
  '>': '\\u003e',
  '&': '\\u0026',
  '\u2028': '\\u2028',
  '\u2029': '\\u2029',
};

// Go's encoding/json string encoding: the escapes above, other control characters and DEL as
// \u00xx, and a lone surrogate (invalid UTF-8 in Go's terms) as the replacement character.
function quote(text) {
  let out = '"';
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    const ch = text[i];
    if (ESCAPES[ch] !== undefined) {
      out += ESCAPES[ch];
    } else if (code < 0x20 || code === 0x7f) {
      out += `\\u${code.toString(16).padStart(4, '0')}`;
    } else if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        out += ch + text[i + 1];
        i += 1;
      } else {
        out += '\\ufffd';
      }
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      out += '\\ufffd';
    } else {
      out += ch;
    }
  }
  return `${out}"`;
}

function scalarText(value) {
  if (value === null) return 'null';
  if (value === true) return 'true';
  if (value === false) return 'false';
  if (value instanceof RegoNumber) return value.text;
  if (typeof value === 'string') return quote(value);
  return null;
}

function pushSeq(stack, items) {
  stack.push(']');
  for (let i = items.length - 1; i >= 0; i -= 1) {
    stack.push({ v: items[i] });
    if (i > 0) stack.push(',');
  }
}

function pushObject(stack, obj) {
  // ast.JSON: a non-string key is written as its own JSON text, so distinct keys can land on one
  // output key ({1: "a", "1": "b"}); entries arrive in compare() order and the later one stands,
  // as in OPA's map. Go's json.Marshal then writes the map keys in sorted order.
  const byOutKey = new Map();
  for (const [k, v] of obj.entries()) byOutKey.set(typeof k === 'string' ? k : marshal(k), v);
  const pairs = [...byOutKey.entries()].sort((a, b) => compareStrings(a[0], b[0]));
  stack.push('}');
  for (let i = pairs.length - 1; i >= 0; i -= 1) {
    stack.push({ v: pairs[i][1] }, `${quote(pairs[i][0])}:`);
    if (i > 0) stack.push(',');
  }
}

/** marshal(value): the JSON text json.marshal writes for `value`. */
export function marshal(value) {
  const fast = scalarText(value);
  if (fast !== null) return fast;
  const parts = [];
  const stack = [{ v: value }];
  while (stack.length > 0) {
    const item = stack.pop();
    if (typeof item === 'string') {
      parts.push(item);
      continue;
    }
    const v = item.v;
    const s = scalarText(v);
    if (s !== null) {
      parts.push(s);
    } else if (Array.isArray(v)) {
      parts.push('[');
      pushSeq(stack, v);
    } else if (v instanceof RegoSet) {
      parts.push('[');
      pushSeq(stack, v.values());
    } else if (v instanceof RegoObject) {
      parts.push('{');
      pushObject(stack, v);
    } else {
      throw new InternalError(`cannot marshal value to JSON: ${String(v)}`);
    }
  }
  return parts.join('');
}

defineBuiltin('json.marshal', { fn: ([value]) => marshal(value) });
