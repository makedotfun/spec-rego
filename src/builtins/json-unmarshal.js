// L067-json-unmarshal: json.unmarshal, json.is_valid, Go's messages for a bad text. Its row is in
// DESIGN.md "Leaves". Parsing is core/json.js (number text kept, repeated key last wins, lone
// surrogate reads as U+FFFD). A number beyond OPA's magnitude cap (about 10^30102, the big.Float
// exponent range) makes unmarshal fail; json.is_valid is syntax only and answers false for a
// non-string instead of raising. Go's scanner nesting cap is 10000.

import { JsonSyntaxError, parseJSON } from '../core/json.js';
import { decimalOf } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isNumber, isObject, isString } from '../core/value.js';

const MAX_EXP = 30102n;
const MAX_DEPTH = 10000;

function tooDeep(text) {
  let depth = 0;
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (ch === '\\') i++;
      else if (ch === '"') inString = false;
    } else if (ch === '"') inString = true;
    else if (ch === '{' || ch === '[') { if (++depth > MAX_DEPTH) return true; } else if (ch === '}' || ch === ']') depth--;
  }
  return false;
}

function checkMagnitude(name, root) {
  const stack = [root];
  while (stack.length > 0) {
    const v = stack.pop();
    if (isNumber(v)) {
      const { sign, exp } = decimalOf(v);
      if (sign !== 0 && (exp > MAX_EXP + 1n || exp < -MAX_EXP)) {
        throw builtinError(name, 'number too big');
      }
    } else if (isArray(v)) stack.push(...v);
    else if (isObject(v)) for (const [, val] of v.entries()) stack.push(val);
  }
}

// unmarshal(name, text): the value of the JSON `text`; throws the eval_builtin_error of the builtin `name`.
export function unmarshal(name, text) {
  operandOf(name, 1, text, 'string');
  if (tooDeep(text)) throw builtinError(name, 'exceeded max depth');
  let value;
  try {
    value = parseJSON(text);
  } catch (err) {
    if (!(err instanceof JsonSyntaxError)) throw err;
    if (err.offset >= text.length) throw builtinError(name, 'unexpected end of JSON input');
    const ch = text[err.offset];
    const shown = ch < ' ' || ch === '\x7f' ? `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}` : ch;
    throw builtinError(name, `invalid character '${shown}' looking for beginning of value`);
  }
  checkMagnitude(name, value);
  return value;
}

defineBuiltin('json.unmarshal', { fn: ([text]) => unmarshal('json.unmarshal', text) });
defineBuiltin('json.is_valid', {
  fn: ([text]) => {
    if (!isString(text) || tooDeep(text)) return false;
    try { parseJSON(text); return true; } catch { return false; }
  },
});
