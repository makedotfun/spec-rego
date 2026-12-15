// L067-json-unmarshal: json.unmarshal, json.is_valid. Semantics are OPA v1.23.0's, which reads the
// text with Go's encoding/json decoder (UseNumber): numbers keep their text, a repeated object key
// keeps its last value, a lone surrogate escape reads as U+FFFD. A bad text is the eval_builtin_error
// with Go's syntax message; a number whose exponent is beyond OPA's supported range is likewise a
// builtin error (undefined when not strict). json.is_valid is false for a non-string and for a bad
// text, true for one JSON value with only whitespace around it.

import { JsonSyntaxError, parseJSON } from '../core/json.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { typeName } from '../core/value.js';

// OPA refuses a JSON number whose decimal exponent magnitude exceeds this bound.
const MAX_EXPONENT = 10000n;

function checkNumbers(text, value) {
  // Walk the parsed value; any RegoNumber with a huge exponent is refused.
  const stack = [value];
  while (stack.length > 0) {
    const v = stack.pop();
    if (Array.isArray(v)) stack.push(...v);
    else if (v !== null && typeof v === 'object' && typeName(v) === 'object') {
      for (const [, x] of v) stack.push(x);
    } else if (typeName(v) === 'number') {
      const m = /[eE]([+-]?[0-9]+)$/.exec(v.text);
      if (m !== null) {
        const e = BigInt(m[1]);
        if (e > MAX_EXPONENT || e < -MAX_EXPONENT) {
          throw new JsonSyntaxError(text.indexOf(v.text), 'number exponent out of range');
        }
      }
    }
  }
  return value;
}

function goChar(ch) {
  if (ch === undefined) return 'unexpected end of JSON input';
  const code = ch.codePointAt(0);
  if (code < 0x20) return `invalid character '\\x${code.toString(16).padStart(2, '0')}'`;
  return `invalid character '${ch}'`;
}

// Go's encoding/json syntax message for the first character that does not fit, by context.
// The core reader reports the offset; the context is recovered from the text before it.
function goMessage(text, offset) {
  if (offset >= text.length) return 'unexpected end of JSON input';
  const ch = text[offset];
  const before = text.slice(0, offset).trimEnd();
  const prev = before[before.length - 1];
  if (prev === undefined || prev === '[' || prev === '{' || prev === ',' || prev === ':') {
    if (prev === '{' || (prev === ',' && inObject(text, offset))) {
      return `${goChar(ch)} looking for beginning of object key string`;
    }
    return `${goChar(ch)} looking for beginning of value`;
  }
  if (prev === '"') return `${goChar(ch)} after object key:value pair`;
  return `${goChar(ch)} after top-level value`;
}

function inObject(text, offset) {
  let depth = 0;
  let inStr = false;
  let lastOpen = '';
  for (let i = 0; i < offset; i++) {
    const c = text[i];
    if (inStr) {
      if (c === '\\') i++;
      else if (c === '"') inStr = false;
    } else if (c === '"') inStr = true;
    else if (c === '{' || c === '[') { depth++; lastOpen = c; }
    else if (c === '}' || c === ']') depth--;
  }
  return depth > 0 && lastOpen === '{';
}

/** unmarshal(name, text): the value of the JSON `text`; throws the eval_builtin_error of `name`. */
export function unmarshal(name, text) {
  try {
    return checkNumbers(text, parseJSON(text));
  } catch (e) {
    if (e instanceof JsonSyntaxError) throw builtinError(name, goMessage(text, e.offset));
    throw e;
  }
}

function isValid([x]) {
  if (typeof x !== 'string') return false;
  try {
    checkNumbers(x, parseJSON(x));
    return true;
  } catch {
    return false;
  }
}

defineBuiltin('json.unmarshal', {
  fn: ([x]) => unmarshal('json.unmarshal', operandOf('json.unmarshal', 1, x, 'string')),
});
defineBuiltin('json.is_valid', { fn: isValid });
