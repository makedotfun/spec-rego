// L040-numbers-range: numbers.range, numbers.range_step. Its row is in DESIGN.md "Leaves".
//
// OPA's numbers.range (topdown/builtins.go: builtinNumbersRange) is the inclusive array of integers from the
// first operand to the second, ascending or descending as the endpoints order them: numbers.range(-2, 3) is
// [-2, -1, 0, 1, 2, 3], numbers.range(2, -3) is [2, 1, 0, -1, -2, -3], and equal endpoints answer the one
// element. numbers.range_step (builtinNumbersRangeStep) takes the step's size as a third operand and keeps
// the direction the endpoints give: numbers.range_step(0, -10, 2) is [0, -2, -4, -6, -8, -10], stopping at
// the last value not past the end, so numbers.range_step(10, 3, 2) is [10, 8, 6, 4]. The endpoints and the
// step are arbitrary-precision integers, counted exactly: numbers.range(49649733057, 49649733060) keeps every
// digit, and a step of 99999999999999999999 over [0, 10] answers [0]. Operands are checked left to right: a
// non-number is eval_type_error `numbers.range: operand 1 must be number but got <type>` and a floating-point
// number is eval_type_error `numbers.range: operand 1 must be integer number but got floating-point number`
// (1.0 is an integer). The step must be positive whatever the direction: zero or negative is
// eval_builtin_error `numbers.range_step: step must be a positive integer`, checked after all three operands
// are known integers. There is no wrong-direction error and no empty answer: the direction comes from the
// endpoints, never from the step's sign.

import { decimalOf, isInteger, num, toBigInt } from '../core/number.js';
import { builtinError, operandError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isNumber } from '../core/value.js';

// The operand as a bigint, or OPA's refusal of a non-number or a floating-point number.
function bigIntOperand(name, pos, value) {
  if (!isNumber(value)) throw operandTypeError(name, pos, value, 'number');
  const i = toBigInt(value);
  if (i !== null) return i;
  if (!isInteger(value)) throw operandError(name, pos, 'must be integer number but got floating-point number');
  // An integer past toBigInt's digit cap: still an integer, built from its decimal form.
  const d = decimalOf(value);
  return BigInt(d.sign) * BigInt(d.digits) * 10n ** (d.exp - BigInt(d.digits.length));
}

function range(name, [a, b, stepValue]) {
  const from = bigIntOperand(name, 1, a);
  const to = bigIntOperand(name, 2, b);
  let step = 1n;
  if (stepValue !== undefined) {
    step = bigIntOperand(name, 3, stepValue);
    if (step <= 0n) throw builtinError(name, 'step must be a positive integer');
  }
  const out = [];
  if (from <= to) {
    for (let v = from; v <= to; v += step) out.push(num(v));
  } else {
    for (let v = from; v >= to; v -= step) out.push(num(v));
  }
  return arrayOf(out);
}

defineBuiltin('numbers.range', { fn: (args) => range('numbers.range', args) });
defineBuiltin('numbers.range_step', { fn: (args) => range('numbers.range_step', args) });
