// L066-json-marshal-options: json.marshal_with_options (DESIGN.md "Leaves"), as OPA v1.23.0 gives it. The value is
// first written compact exactly as json.marshal writes it (L065: numbers keep their text, sets are arrays in set
// order, object keys become strings sorted by code point, strings HTML-escaped); then, when pretty printing is on,
// Go's json.Indent reshapes that text: prefix at the start of every line, one indent per nesting level, a space
// after each colon, empty arrays/objects left compact, and string contents never touched. Options: "pretty"
// (boolean), "prefix" and "indent" (strings). Giving prefix or indent turns pretty on unless pretty is explicitly
// false (which ignores both); pretty alone indents with a tab; no options at all is the compact form. An unknown
// key, or a value of the wrong type, is an eval_type_error on operand 2.

import { operandError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { compareStrings, isArray, isBoolean, isObject, isSet, isString, typeName } from '../core/value.js';

const NAME = 'json.marshal_with_options';

// A quoted string as Go's HTML-safe encoder writes it: JSON quoting, then <, >, &, U+2028, U+2029 as \uXXXX
// (those characters can only occur inside the string's own text, never as JSON structure).
const quote = (s) => JSON.stringify(s).replace(/[<>&\u2028\u2029]/g,
  (ch) => `\\u${ch.codePointAt(0).toString(16).padStart(4, '0')}`);

// The compact text, built with an explicit stack of pending pieces (['text', literal] or ['value', v]) so deeply
// nested values cannot overflow the call stack. Object keys are named first (a non-string key by its own compact
// text, computed by this same routine) and sorted by code point before their values are queued.
function encode(root) {
  const parts = [];
  const stack = [['value', root]];
  while (stack.length > 0) {
    const [kind, item] = stack.pop();
    if (kind === 'text') parts.push(item);
    else if (isString(item)) parts.push(quote(item));
    else if (isArray(item) || isSet(item)) {
      const items = isSet(item) ? item.values() : item;
      stack.push(['text', ']']);
      for (let i = items.length - 1; i >= 0; i--) {
        stack.push(['value', items[i]]);
        if (i > 0) stack.push(['text', ',']);
      }
      stack.push(['text', '[']);
    } else if (isObject(item)) {
      const named = item.entries().map(([k, x]) => [isString(k) ? k : encode(k), x]);
      named.sort((a, b) => compareStrings(a[0], b[0]));
      stack.push(['text', '}']);
      for (let i = named.length - 1; i >= 0; i--) {
        stack.push(['value', named[i][1]]);
        stack.push(['text', `${quote(named[i][0])}:`]);
        if (i > 0) stack.push(['text', ',']);
      }
      stack.push(['text', '{']);
    } else parts.push(item === null || isBoolean(item) ? String(item) : item.text);
  }
  return parts.join('');
}

// Go encoding/json Indent over compact JSON text: prefix opens every line, indent repeats per level.
function indentJSON(src, prefix, indent) {
  let out = prefix;
  let depth = 0;
  let inString = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inString) {
      out += ch;
      if (ch === '\\') out += src[++i];
      else if (ch === '"') inString = false;
    } else if (ch === '"') {
      inString = true;
      out += ch;
    } else if (ch === '{' || ch === '[') {
      const close = ch === '{' ? '}' : ']';
      if (src[i + 1] === close) {
        out += ch + close;
        i++;
      } else {
        depth++;
        out += `${ch}\n${prefix}${indent.repeat(depth)}`;
      }
    } else if (ch === '}' || ch === ']') {
      depth--;
      out += `\n${prefix}${indent.repeat(depth)}${ch}`;
    } else if (ch === ',') {
      out += `,\n${prefix}${indent.repeat(depth)}`;
    } else if (ch === ':') {
      out += ': ';
    } else {
      out += ch;
    }
  }
  return out;
}

function readOptions(raw) {
  const options = operandOf(NAME, 2, raw, 'object');
  const read = { pretty: undefined, prefix: '', indent: '\t', shaped: false };
  for (const [key, value] of options.entries()) {
    if (key === 'pretty' && isBoolean(value)) read.pretty = value;
    else if (key === 'prefix' && isString(value)) { read.prefix = value; read.shaped = true; }
    else if (key === 'indent' && isString(value)) { read.indent = value; read.shaped = true; }
    else if (key === 'pretty' || key === 'prefix' || key === 'indent') {
      const want = key === 'pretty' ? 'boolean' : 'string';
      throw operandError(NAME, 2, `must be object containing ${want} value for key "${key}" but got ${typeName(value)}`);
    } else {
      throw operandError(NAME, 2, `object contained unknown key ${isString(key) ? quote(key) : encode(key)}`);
    }
  }
  return read;
}

function marshalWithOptions([value, rawOptions]) {
  const { pretty, prefix, indent, shaped } = readOptions(rawOptions);
  const compact = encode(value);
  return pretty ?? shaped ? indentJSON(compact, prefix, indent) : compact;
}

defineBuiltin(NAME, { fn: marshalWithOptions });
