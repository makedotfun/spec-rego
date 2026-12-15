// L067-json-unmarshal: json.unmarshal and json.is_valid (DESIGN.md "Leaves"), as OPA v1.23.0's topdown/encoding.go
// has them. json.unmarshal(text) is the value of the JSON text, read as OPA reads it (util.UnmarshalJSON, then
// ast.InterfaceToValue): a bad text, a second value after the first, or a number OPA cannot hold is the
// eval_builtin_error `json.unmarshal: <Go's message>`; an operand that is no string is an eval_type_error.
// json.is_valid(text) is Go's json.Valid: one value and blanks; any operand that is no string is just false.
// The syntax and Go's words are in json-unmarshal/scan.js, the number limits in json-unmarshal/numbers.js.

import { parseJSON } from '../core/json.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isString } from '../core/value.js';
import { checkNumbers } from './json-unmarshal/numbers.js';
import { GoJsonError, checkRest, firstValueEnd, isValidJSON } from './json-unmarshal/scan.js';

// The value of the JSON `text`, or GoJsonError: the first value's syntax, then what follows it, then its numbers.
function decode(text) {
  const end = firstValueEnd(text);
  const value = parseJSON(text.slice(0, end));
  checkRest(text, end);
  checkNumbers(value);
  return value;
}

/** unmarshal(name, text): the value of the JSON `text`; throws the eval_builtin_error of the builtin `name`. */
export function unmarshal(name, text) {
  try {
    return decode(text);
  } catch (err) {
    if (err instanceof GoJsonError) throw builtinError(name, err.message);
    throw err;
  }
}

defineBuiltin('json.unmarshal', {
  fn: ([text]) => unmarshal('json.unmarshal', operandOf('json.unmarshal', 1, text, 'string')),
});
defineBuiltin('json.is_valid', { fn: ([text]) => isString(text) && isValidJSON(text) });
