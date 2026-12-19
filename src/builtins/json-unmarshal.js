// L067-json-unmarshal: json.unmarshal, json.is_valid, Go's messages for a bad text. Its row is in DESIGN.md "Leaves".
//
// OPA's builtinJSONUnmarshal (topdown/encoding.go) reads the string (eval_type_error `json.unmarshal: operand 1 must
// be string but got <type>`) with util.UnmarshalJSON: a json.Decoder with UseNumber reads one value, so a bad text is
// eval_builtin_error `json.unmarshal: <Go's decoder message>` (`invalid character 'x' looking for beginning of value`,
// `unexpected EOF`, `EOF` for an empty text, `error: invalid character '2' after top-level value` for trailing data),
// and ast.InterfaceToValue then refuses a number whose exponent is too large: `invalid number: number too big` once
// the value's binary exponent passes 100000 either way (NumberChecked lets an exponent of at most 25000 minus the
// mantissa's length through unchecked), `invalid number: invalid float` for an exponent beyond an int64.
// json.is_valid is json.Valid: false for a bad text and for any operand that is no string, never an error.

import { parseJSON } from '../core/json.js';
import { decimalOf } from '../core/number.js';
import { builtinError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isNumber, isObject, isSet, isString } from '../core/value.js';
import { decodeError, valid } from './json-unmarshal/scanner.js';

const MAX_EXP = 100000;
const SMALL_EXP = MAX_EXP / 4;
const INT64_MAX = 9223372036854775807n;
const LOG2_10 = Math.log2(10);

/** NumberChecked's complaint about the number `n`, or null. */
function numberProblem(n) {
  const at = n.text.search(/[eE]/);
  if (at < 0) return null;
  const expText = n.text.slice(at + 1).replace(/^\+/, '');
  const exp = BigInt(expText);
  const mag = exp < 0n ? -exp : exp;
  if (mag > INT64_MAX) return 'invalid float';
  if (BigInt(at) + mag <= BigInt(SMALL_EXP)) return null;
  const d = decimalOf(n);
  if (d.sign === 0) return null;
  // MantExp: value = 0.digits x 10^exp = mant x 2^e with 0.5 <= mant < 1.
  const lead = Number(`0.${d.digits.slice(0, 17)}`);
  const e = Math.floor((Number(d.exp) + Math.log10(lead)) * LOG2_10) + 1;
  return e > MAX_EXP || e < -MAX_EXP ? 'number too big' : null;
}

function firstNumberProblem(v) {
  if (isNumber(v)) return numberProblem(v);
  const items = isArray(v) ? v : isSet(v) ? v.values() : isObject(v) ? v.entries().flat() : [];
  for (const item of items) {
    const problem = firstNumberProblem(item);
    if (problem !== null) return problem;
  }
  return null;
}

/** The value of the JSON `text`; throws the eval_builtin_error of the builtin `name` for a bad text. */
export function unmarshal(name, text) {
  const problem = decodeError(text);
  if (problem !== null) throw builtinError(name, problem);
  const value = parseJSON(text);
  const bad = firstNumberProblem(value);
  if (bad !== null) throw builtinError(name, `invalid number: ${bad}`);
  return value;
}

defineBuiltin('json.unmarshal', {
  fn: ([v]) => {
    if (!isString(v)) throw operandTypeError('json.unmarshal', 1, v, 'string');
    return unmarshal('json.unmarshal', v);
  },
});

defineBuiltin('json.is_valid', { fn: ([v]) => isString(v) && valid(v) });
