// L066-json-marshal-options: json.marshal_with_options: prefix, indent, pretty. Its row is in DESIGN.md "Leaves".
//
// OPA's builtinJSONMarshalWithOptions (topdown/json.go) reads the options object, then encodes the value with Go's
// encoding/json Encoder, calling SetIndent(prefix, indent) when pretty printing is on. The encoding is Go's, not
// JSON.stringify's: `<`, `>` and `&` in a string are written \u003c, \u003e and \u0026, U+2028 and U+2029 are
// written \u2028 and \u2029, other control characters are \u00xx apart from \n, \r and \t, and a character that is
// not valid Unicode (a lone surrogate here) is written \ufffd. A number is its own text, a set is the array of its
// elements in compare() order, and an object is its entries in compare() order of keys, a non-string key written as
// the string of its own JSON encoding (so {1: "a"} encodes as {"1":"a"} and {[1, 2]: 3} as {"[1,2]":3}).
//
// The options: "prefix" and "indent" are strings, "pretty" is a boolean. Giving prefix or indent turns pretty
// printing on, as does "pretty": true; "pretty": false turns it off even when prefix and indent are given, and the
// empty object encodes compactly. Pretty printing defaults to a tab indent and an empty prefix, each overridden by
// an explicit value (an explicit empty indent still pretty prints, with newlines and no indentation). An unknown
// key, or a known key of the wrong type, is an eval_type_error naming operand 2; so is an options value that is
// not an object at all, which only a dynamic value can be, the catalogue's type refusing the rest at compile time.

import { InternalError } from '../core/errors.js';
import { operandError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { quote, textOf } from '../core/text.js';
import { isArray, isBoolean, isNumber, isObject, isSet, isString, typeName } from '../core/value.js';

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

/** `s` as Go's JSON encoder writes a string, quotes included. */
function encodeString(s) {
  let out = '"';
  for (const ch of s) {
    const esc = ESCAPES[ch];
    if (esc !== undefined) out += esc;
    else {
      const cp = ch.codePointAt(0);
      if (cp < 0x20) out += `\\u${cp.toString(16).padStart(4, '0')}`;
      else if (cp >= 0xd800 && cp <= 0xdfff) out += '\\ufffd';
      else out += ch;
    }
  }
  return `${out}"`;
}

// Pushes `parts` (literal texts and {v} values) so they pop in written order.
function pushParts(stack, parts) {
  for (let i = parts.length - 1; i >= 0; i -= 1) {
    const part = parts[i];
    stack.push(typeof part === 'string' ? { text: part } : part);
  }
}

function sequenceParts(items, open, close) {
  const parts = [open];
  items.forEach((item, i) => {
    if (i > 0) parts.push(',');
    parts.push({ v: item });
  });
  parts.push(close);
  return parts;
}

function objectParts(obj) {
  const parts = ['{'];
  obj.entries().forEach(([key, value], i) => {
    if (i > 0) parts.push(',');
    parts.push(isString(key) ? encodeString(key) : encodeString(encode(key)), ':', { v: value });
  });
  parts.push('}');
  return parts;
}

/** The compact JSON text Go's encoder gives `root`, built with an explicit stack so deep nesting is safe. */
function encode(root) {
  const out = [];
  const stack = [{ v: root }];
  while (stack.length > 0) {
    const frame = stack.pop();
    if (frame.text !== undefined) {
      out.push(frame.text);
      continue;
    }
    const v = frame.v;
    if (v === null) out.push('null');
    else if (isBoolean(v)) out.push(v ? 'true' : 'false');
    else if (isString(v)) out.push(encodeString(v));
    else if (isNumber(v)) out.push(v.text);
    else if (isArray(v)) pushParts(stack, sequenceParts(v, '[', ']'));
    else if (isSet(v)) pushParts(stack, sequenceParts(v.values(), '[', ']'));
    else if (isObject(v)) pushParts(stack, objectParts(v));
    else throw new InternalError(`not a Rego value: ${String(v)}`);
  }
  return out.join('');
}

/** Go's Indent of the compact text `compact`: prefix at the start of every line, indent once per level. */
function indentText(compact, prefix, indent) {
  let out = prefix;
  let depth = 0;
  let inString = false;
  for (let i = 0; i < compact.length; i += 1) {
    const c = compact[i];
    if (inString) {
      out += c;
      if (c === '\\') out += compact[(i += 1)];
      else if (c === '"') inString = false;
    } else if (c === '"') {
      inString = true;
      out += c;
    } else if (c === '{' || c === '[') {
      const close = c === '{' ? '}' : ']';
      if (compact[i + 1] === close) {
        out += c + close;
        i += 1;
      } else {
        depth += 1;
        out += `${c}\n${prefix}${indent.repeat(depth)}`;
      }
    } else if (c === '}' || c === ']') {
      depth -= 1;
      out += `\n${prefix}${indent.repeat(depth)}${c}`;
    } else if (c === ',') {
      out += `,\n${prefix}${indent.repeat(depth)}`;
    } else if (c === ':') {
      out += ': ';
    } else {
      out += c;
    }
  }
  return out;
}

function stringOption(key, value) {
  if (!isString(value)) {
    throw operandError(NAME, 2, `object key ${quote(key)} must be string but got ${typeName(value)}`);
  }
  return value;
}

/** The options of operand 2 as {pretty, prefix, indent}, or the eval_type_error OPA reports for a bad one. */
function parseOptions(options) {
  if (!isObject(options)) throw operandTypeError(NAME, 2, options, 'object');
  let prefix = '';
  let indent = '\t';
  let pretty;
  let shaped = false;
  for (const [key, value] of options.entries()) {
    if (key === 'prefix') {
      prefix = stringOption(key, value);
      shaped = true;
    } else if (key === 'indent') {
      indent = stringOption(key, value);
      shaped = true;
    } else if (key === 'pretty') {
      if (!isBoolean(value)) {
        throw operandError(NAME, 2, `object key ${quote(key)} must be boolean but got ${typeName(value)}`);
      }
      pretty = value;
    } else {
      throw operandError(NAME, 2, `object contained unknown key ${isString(key) ? quote(key) : textOf(key)}`);
    }
  }
  return { pretty: pretty !== false && (pretty === true || shaped), prefix, indent };
}

defineBuiltin(NAME, {
  fn: ([value, options]) => {
    const { pretty, prefix, indent } = parseOptions(options);
    const compact = encode(value);
    return pretty ? indentText(compact, prefix, indent) : compact;
  },
});
