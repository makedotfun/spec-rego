// L047-array-concat-slice: array.concat, array.slice. Its row is in DESIGN.md "Leaves".
//
// OPA's array builtins (topdown/array.go): array.concat is the two arrays' elements in order, in a new array;
// array.slice is the elements from the start index up to but not including the stop index, with both indices
// clamped into the array: a negative index counts as 0 (never from the end, as some languages slice), an index
// past the end counts as the length, and a start at or past the stop is the empty array. So both indices
// negative, a stop before the start, and a range wholly past the end are all `[]`, while `array.slice(xs, -1, 2)`
// is the first two elements.
//
// Operands are checked in order, each refusal an eval_type_error in OPA's words: a non-array where an array
// belongs, a non-number where an index belongs, and an index that is not an integer number. An index is an
// integer the way ast.Number.Int reads one (util.Atoi64): digits with an optional sign and nothing after a
// decimal point but zeros, at most 19 characters after the sign, fitting an int64. So `1.0` and `-0` are
// indices and `1e0`, `1.5` and a 20-digit integer are not, and each of those is refused as a floating-point
// number. Whether an error stops the query or only leaves the call undefined is the evaluator's business
// (DESIGN.md "Builtin errors").

import { operandError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray, isNumber } from '../core/value.js';

function arrayOperand(name, pos, value) {
  if (!isArray(value)) throw operandTypeError(name, pos, value, 'array');
  return value;
}

// The index operand at `pos` as a bigint, or the eval_type_error OPA's IntOperand raises for it.
function intOperand(name, pos, value) {
  if (!isNumber(value)) throw operandTypeError(name, pos, value, 'number');
  const m = /^(-?)([0-9]+)(?:\.0+)?$/.exec(value.text);
  const fail = () => {
    throw operandError(name, pos, 'must be integer number but got floating-point number');
  };
  if (m === null || value.text.length - m[1].length > 19) fail();
  let n = BigInt.asIntN(64, BigInt(m[2]));
  if (m[1] === '-') n = BigInt.asIntN(64, -n);
  if (m[1] === '-' ? n > 0n : n < 0n) fail();
  return n;
}

function concat([a, b]) {
  const xs = arrayOperand('array.concat', 1, a);
  const ys = arrayOperand('array.concat', 2, b);
  return arrayOf([...xs, ...ys]);
}

function slice([a, start, stop]) {
  const xs = arrayOperand('array.slice', 1, a);
  const from = intOperand('array.slice', 2, start);
  const to = intOperand('array.slice', 3, stop);
  const clamp = (index) => (index < 0n ? 0 : index > BigInt(xs.length) ? xs.length : Number(index));
  const lo = clamp(from);
  const hi = clamp(to);
  return arrayOf(lo >= hi ? [] : xs.slice(lo, hi));
}

defineBuiltin('array.concat', { fn: concat });
defineBuiltin('array.slice', { fn: slice });
