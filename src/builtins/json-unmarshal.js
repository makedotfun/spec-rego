// L067-json-unmarshal: json.unmarshal, json.is_valid, Go's messages for a bad text. Its row is in DESIGN.md
// "Leaves".
//
// OPA's builtinJSONUnmarshal decodes with encoding/json (UseNumber) and reports a bad text as the decoder's
// SyntaxError, so the text is judged first by the Go scanner (json-unmarshal/scanner.js) for its message, and
// the value is then core/json.js's parseJSON: numbers keep their text, a repeated key's last value stands, a
// lone surrogate escape reads as U+FFFD. A number past OPA's magnitude bound (its order beyond 10^30102, or
// its reciprocal's) is refused as OPA refuses it, "number too big": the guard that keeps 1e40000 from
// materialising. json.is_valid is Go's json.Valid over the same scanner, and answers false of a non-string
// operand where unmarshal raises the type error, as OPA's builtinJSONIsValid does.

import { parseJSON } from '../core/json.js';
import { decimalOf, RegoNumber } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isObject } from '../core/value.js';
import { jsonSyntaxError } from './json-unmarshal/scanner.js';

// decimalOf's exp (value = 0.digits x 10^exp) at OPA's magnitude bound, either side of zero.
const MAX_EXP = 30103n;
const MIN_EXP = -30149n;

function checkMagnitude(name, value) {
  if (value instanceof RegoNumber) {
    const { sign, exp } = decimalOf(value);
    if (sign !== 0 && (exp > MAX_EXP || exp < MIN_EXP)) throw builtinError(name, 'number too big');
    return;
  }
  if (isArray(value)) {
    for (const item of value) checkMagnitude(name, item);
  } else if (isObject(value)) {
    for (const [, item] of value.entries()) checkMagnitude(name, item);
  }
}

/** unmarshal(name, text): the value of the JSON `text`; throws the eval_builtin_error of the builtin `name`. */
export function unmarshal(name, text) {
  const err = jsonSyntaxError(text);
  if (err !== null) throw builtinError(name, err);
  const value = parseJSON(text);
  checkMagnitude(name, value);
  return value;
}

defineBuiltin('json.unmarshal', {
  fn: ([text], { name }) => unmarshal(name, operandOf(name, 1, text, 'string')),
});

defineBuiltin('json.is_valid', {
  fn: ([text]) => typeof text === 'string' && jsonSyntaxError(text) === null,
});
