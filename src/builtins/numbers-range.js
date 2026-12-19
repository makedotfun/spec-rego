// L040-numbers-range: numbers.range, numbers.range_step. Its row is in DESIGN.md "Leaves".
//
// Both return the array of integers from the first bound toward the second, inclusive, stepping by one
// (numbers.range) or by the given positive step (numbers.range_step); the direction follows the bounds, so a
// descending pair counts down and the step itself is always positive. Bounds and step must be integer-valued
// numbers: a floating-point operand is an eval_type_error in OPA's words, and a step that is not positive is an
// eval_builtin_error. Values are exact: bounds of any magnitude step in bigint, so a range beside 2^53 keeps
// every integer distinct.

import { CODES, regoError } from '../core/errors.js';
import { num, toBigInt } from '../core/number.js';
import { builtinError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isNumber } from '../core/value.js';

// The integer value of operand `pos` of `name`, or OPA's error for a non-number or a floating-point number.
function integerOperand(name, pos, value) {
  if (!isNumber(value)) throw operandTypeError(name, pos, value, 'number');
  const n = toBigInt(value);
  if (n === null) {
    throw regoError(
      CODES.evalType,
      `${name}: operand ${pos} must be integer number but got floating-point number`,
    );
  }
  return n;
}

// The integers from `a` toward `b` inclusive, `step` apart; `step` is positive, the sign comes from the bounds.
function rangeArray(a, b, step) {
  const out = [];
  if (a <= b) {
    for (let x = a; x <= b; x += step) out.push(num(x));
  } else {
    for (let x = a; x >= b; x -= step) out.push(num(x));
  }
  return arrayOf(out);
}

function numbersRange([a, b]) {
  const lo = integerOperand('numbers.range', 1, a);
  const hi = integerOperand('numbers.range', 2, b);
  return rangeArray(lo, hi, 1n);
}

function numbersRangeStep([a, b, step]) {
  const lo = integerOperand('numbers.range_step', 1, a);
  const hi = integerOperand('numbers.range_step', 2, b);
  const by = integerOperand('numbers.range_step', 3, step);
  if (by <= 0n) throw builtinError('numbers.range_step', 'step must be a positive integer');
  return rangeArray(lo, hi, by);
}

defineBuiltin('numbers.range', { fn: numbersRange });
defineBuiltin('numbers.range_step', { fn: numbersRangeStep });
