// L066-json-marshal-options: json.marshal_with_options: prefix, indent, pretty. Its row is in DESIGN.md "Leaves".
//
// The value is written exactly as json.marshal writes it (the parent leaf L065 has not landed, so that writing is
// reproduced here): a set is an array of its elements in compare() order, an object is a JSON object whose keys are
// strings -- a string key as itself, any other key as the JSON text of the key, two keys landing on one output key
// collapsing to the later in compare() order -- written in key order, a number keeps its own text, and strings are
// escaped as Go's encoding/json escapes them with HTML escaping on (<, > and & as \u003c, \u003e and \u0026,
// U+2028 and U+2029 escaped, the usual short escapes, other control characters as \u00xx, a lone surrogate as
// \ufffd).
//
// The options object may hold only "pretty" (boolean), "prefix" (string) and "indent" (string); any other key is
// the eval_type_error `json.marshal_with_options: operand 2 object contained unknown key "<key>"`. Pretty printing
// is Go's MarshalIndent over the compact text: the prefix stands at the start of every line, each nesting level
// adds one indent, a colon gains a following space, and an empty array or object stays inline. Whether to print
// pretty: an explicit "pretty" decides; without one, the presence of "prefix" or "indent" (even empty) turns it
// on, and an empty options object writes compact. The indent defaults to a tab and the prefix to nothing, so
// {"pretty": true} indents with tabs, {"prefix": "JSON => "} prefixes every line and indents with tabs, and
// {"pretty": false, "prefix": "NO!", "indent": "BAD!"} writes compact, ignoring both.

import { InternalError } from '../core/errors.js';
import { RegoNumber } from '../core/number.js';
import { operandError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { RegoObject, RegoSet, compareStrings, isBoolean, isString, typeName } from '../core/value.js';

const NAME = 'json.marshal_with_options';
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

function escapeChar(ch) {
  const esc = ESCAPES[ch];
  if (esc !== undefined) return esc;
  const cp = ch.codePointAt(0);
  if (cp < 0x20) return `\\u${cp.toString(16).padStart(4, '0')}`;
  if (cp >= 0xd800 && cp <= 0xdfff) return '\\ufffd';
  return ch;
}

/** `s` as a JSON string in Go's encoding/json, HTML escaping on. */
function quoteGo(s) {
  let out = '"';
  for (const ch of s) out += escapeChar(ch);
  return `${out}"`;
}

// The JSON text of a scalar, or null when `v` is a composite (or no Rego value at all).
function scalarText(v) {
  if (v === null) return 'null';
  if (v === true) return 'true';
  if (v === false) return 'false';
  if (isString(v)) return quoteGo(v);
  if (v instanceof RegoNumber) return v.text;
  return null;
}

// Push `items` (in the order they are to be written) so they pop in that order.
function pushAll(stack, items) {
  for (let i = items.length - 1; i >= 0; i -= 1) stack.push(items[i]);
}

function pushSequence(stack, values) {
  const items = [{ emit: '[' }];
  values.forEach((v, i) => {
    if (i > 0) items.push({ emit: ',' });
    items.push({ value: v });
  });
  items.push({ emit: ']' });
  pushAll(stack, items);
}

// An object frame: its entries in compare() order, the output key of each (a string key at once, any other key
// once its JSON text has been written into a buffer of its own), and how far that writing has got.
function startObject(stack, obj) {
  const entries = obj.entries();
  const frame = { entries, keyTexts: entries.map(([k]) => (isString(k) ? k : null)), next: 0 };
  stack.push({ object: frame });
}

// Every output key known: one entry per output key, the later of two that collide standing, written in key order.
function pushObject(stack, frame) {
  const byKey = new Map();
  frame.entries.forEach(([, v], i) => byKey.set(frame.keyTexts[i], v));
  const pairs = [...byKey.entries()].sort((a, b) => compareStrings(a[0], b[0]));
  const items = [{ emit: '{' }];
  pairs.forEach(([k, v], i) => {
    if (i > 0) items.push({ emit: ',' });
    items.push({ emit: `${quoteGo(k)}:` }, { value: v });
  });
  items.push({ emit: '}' });
  pushAll(stack, items);
}

// Write the next non-string key's JSON text into a fresh buffer, then come back to this frame; with no key left,
// write the object itself.
function advanceObject(stack, buffers, frame) {
  while (frame.next < frame.entries.length && frame.keyTexts[frame.next] !== null) frame.next += 1;
  if (frame.next >= frame.entries.length) {
    pushObject(stack, frame);
    return;
  }
  const index = frame.next;
  frame.next += 1;
  buffers.push([]);
  pushAll(stack, [{ value: frame.entries[index][0] }, { keyDone: frame, index }, { object: frame }]);
}

function expand(stack, v) {
  const scalar = scalarText(v);
  if (scalar !== null) stack.push({ emit: scalar });
  else if (Array.isArray(v)) pushSequence(stack, v);
  else if (v instanceof RegoSet) pushSequence(stack, v.values());
  else if (v instanceof RegoObject) startObject(stack, v);
  else throw new InternalError(`not a Rego value: ${String(v)}`);
}

/** The compact JSON text of `value`, as json.marshal writes it. Explicit stack: deep nesting is safe. */
function marshal(value) {
  const buffers = [[]];
  const stack = [{ value }];
  while (stack.length > 0) {
    const item = stack.pop();
    if (item.emit !== undefined) buffers[buffers.length - 1].push(item.emit);
    else if (item.keyDone !== undefined) item.keyDone.keyTexts[item.index] = buffers.pop().join('');
    else if (item.object !== undefined) advanceObject(stack, buffers, item.object);
    else expand(stack, item.value);
  }
  return buffers[0].join('');
}

// Go's json.Indent over compact text: prefix at every line start, one indent per level, ": " after a colon, and
// an empty array or object left inline. Braces and commas inside strings are text, not structure.
function indentText(text, prefix, indent) {
  let out = prefix;
  let depth = 0;
  let inString = false;
  let escaped = false;
  const newline = (level) => `\n${prefix}${indent.repeat(level)}`;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      out += ch;
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
    } else if (ch === '"') {
      inString = true;
      out += ch;
    } else if (ch === '{' || ch === '[') {
      const close = ch === '{' ? '}' : ']';
      if (text[i + 1] === close) {
        out += ch + close;
        i += 1;
      } else {
        depth += 1;
        out += ch + newline(depth);
      }
    } else if (ch === '}' || ch === ']') {
      depth -= 1;
      out += newline(depth) + ch;
    } else if (ch === ',') {
      out += ch + newline(depth);
    } else if (ch === ':') {
      out += ': ';
    } else {
      out += ch;
    }
  }
  return out;
}

// The options, read in compare() order of keys so the first bad key is the one refused. Presence is kept apart
// from value: an explicit empty prefix or indent still turns pretty printing on (unless "pretty" says otherwise),
// and an explicit empty indent means newlines with no indentation, not the default tab.
function readOptions(options) {
  operandOf(NAME, 2, options, 'object');
  const read = {};
  for (const [key, value] of options.entries()) {
    if (key === 'pretty' && isBoolean(value)) read.pretty = value;
    else if ((key === 'prefix' || key === 'indent') && isString(value)) read[key] = value;
    else if (key === 'pretty' || key === 'prefix' || key === 'indent') {
      const want = key === 'pretty' ? 'boolean' : 'string';
      throw operandError(NAME, 2, `object contained key "${key}" of type ${typeName(value)}, expected ${want}`);
    } else {
      throw operandError(NAME, 2, `object contained unknown key ${marshal(key)}`);
    }
  }
  return read;
}

function marshalWithOptions([value, options]) {
  const read = readOptions(options);
  const pretty = read.pretty ?? (read.prefix !== undefined || read.indent !== undefined);
  const text = marshal(value);
  return pretty ? indentText(text, read.prefix ?? '', read.indent ?? '\t') : text;
}

defineBuiltin(NAME, { fn: marshalWithOptions });
