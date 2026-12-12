// L067-json-unmarshal: json.unmarshal, json.is_valid, Go's messages for a bad text. Its row is in DESIGN.md
// "Leaves".
//
// OPA's builtinJSONUnmarshal decodes with encoding/json's decoder (UseNumber): one Decode, so the first JSON
// value is the answer and whatever follows it is unread. The text is judged first by the Go scanner
// (json-unmarshal/scanner.js) for the decoder's error — a SyntaxError message, EOF, unexpected EOF — and the
// value is then core/json.js's parseJSON: numbers keep their text, a repeated key's last value stands, a
// lone surrogate escape reads as U+FFFD. A number past OPA's magnitude bound (its order beyond 10^30102, or
// its reciprocal's) is refused as OPA refuses it, "number too big": the guard that keeps 1e40000 from
// materialising. json.is_valid is Go's json.Valid over the same scanner, and answers false of a non-string
// operand where unmarshal raises the type error, as OPA's builtinJSONIsValid does.

import { parseJSON } from '../core/json.js';
import { decimalOf, RegoNumber } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isObject } from '../core/value.js';
import { jsonSyntaxError, scanFirstValue } from './json-unmarshal/scanner.js';

// decimalOf's exp (value = 0.digits x 10^exp) at OPA's magnitude bound, either side of zero.
const MAX_EXP = 30103n;
const MIN_EXP = -30149n;

function checkMagnitude(name, root) {
  const stack = [root];
  while (stack.length !== 0) {
    const value = stack.pop();
    if (value instanceof RegoNumber) {
      const { sign, exp } = decimalOf(value);
      if (sign !== 0 && (exp > MAX_EXP || exp < MIN_EXP)) throw builtinError(name, 'number too big');
    } else if (isArray(value)) {
      stack.push(...value);
    } else if (isObject(value)) {
      for (const [, item] of value.entries()) stack.push(item);
    }
  }
}

/**
 * unmarshal(name, text): the first JSON value of `text`, as a decoder's Decode reads it, whatever follows
 * unread; throws the eval_builtin_error of the builtin `name`.
 */
export function unmarshal(name, text) {
  const { error, valueText } = scanFirstValue(text);
  if (error !== undefined) throw builtinError(name, error);
  const value = parseJSON(valueText);
  checkMagnitude(name, value);
  return value;
}

defineBuiltin('json.unmarshal', {
  fn: ([text], { name }) => unmarshal(name, operandOf(name, 1, text, 'string')),
});

defineBuiltin('json.is_valid', {
  fn: ([text]) => typeof text === 'string' && jsonSyntaxError(text) === null,
});
