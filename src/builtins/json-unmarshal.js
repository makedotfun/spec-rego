// L067-json-unmarshal: json.unmarshal, json.is_valid, Go's messages for a bad text. Its row is in
// DESIGN.md "Leaves".
//
// OPA v1.23.0 (v1/topdown/encoding.go): json.unmarshal refuses a non-string operand as an
// eval_type_error, reads the text with util.UnmarshalJSON (encoding/json, UseNumber, one trailing
// Token check) and converts with ast.InterfaceToValue, whose number check refuses an exponent out
// of range; every failure is an eval_builtin_error in Go's words. json.is_valid answers false for a
// non-string operand and otherwise Go's json.Valid over the whole text, number range unchecked.
// The reading itself is json-unmarshal/parse.js, the number check json-unmarshal/number.js, and
// Go's quoting in the messages json-unmarshal/quote.js.

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isString } from '../core/value.js';
import { JsonFail, isValidText, unmarshalText } from './json-unmarshal/parse.js';

/** unmarshal(name, text): the value of the JSON `text`; throws the eval_builtin_error of the builtin `name`. */
export function unmarshal(name, text) {
  try {
    return unmarshalText(text);
  } catch (err) {
    if (err instanceof JsonFail) throw builtinError(name, err.message);
    throw err;
  }
}

defineBuiltin('json.unmarshal', {
  fn: ([x], { name }) => unmarshal(name, operandOf(name, 1, x, 'string')),
});

defineBuiltin('json.is_valid', {
  fn: ([x]) => isString(x) && isValidText(x),
});
