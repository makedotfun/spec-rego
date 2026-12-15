// L065-json-marshal: json.marshal: Go's encoding of a value. Its row is in DESIGN.md "Leaves".
//
// OPA's builtin (topdown/json.go) turns the value into plain JSON data as ast.JSON does and writes it with Go's
// encoding/json Marshal. That conversion is what decides the shape: a set is an array of its elements in compare()
// order, an object is a JSON object whose keys are strings -- a string key as itself, any other key as the JSON text
// of the key -- and a number keeps its own text (a json.Number, so a big integer and a written 1.0 survive). Two
// keys that land on one output key ({1: "a", "1": "b"}) are one entry of that object, the later in compare() order
// standing. Marshal then writes object keys in string order and escapes strings as Go does with HTML escaping on:
// <, > and & as \u003c, \u003e and \u0026, U+2028 and U+2029 as \u2028 and \u2029, " and \ backslashed, \n, \r
// and \t short, every other control character as \u00xx, and a character that is not valid UTF-8 (here a lone
// surrogate, which a Rego string does not hold) as \ufffd. Everything else, DEL and a genuine U+FFFD included, is
// written as itself. The catalogue declares the operand `any`, so no operand is refused and nothing here fails.

import { InternalError } from '../core/errors.js';
import { RegoNumber } from '../core/number.js';
import { defineBuiltin } from '../core/registry.js';
import { RegoObject, RegoSet, compareStrings, isString } from '../core/value.js';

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

/**
 * marshal(value): the JSON text json.marshal writes for `value`. Built on an explicit stack, with a buffer per
 * non-string object key being written, so a value nested thousands of levels deep does not run out of call stack.
 */
export function marshal(value) {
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

defineBuiltin('json.marshal', { fn: ([value]) => marshal(value) });
