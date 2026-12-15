// L040-numbers-range: numbers.range, numbers.range_step. Its row is in DESIGN.md "Leaves".
//
// numbers.range(a, b) is every integer from a to b inclusive, ascending when a <= b and descending
// otherwise. numbers.range_step(a, b, step) takes that walk in strides of step (a positive integer,
// refused in those words as a builtin error when it is not), towards b in whichever direction b
// lies, stopping at the last value that does not pass b; a step larger than the span gives [a].
// Bounds must be integer numbers (1.0 is; 3.14 is a floating-point number and refused in those
// words), and the walk is exact bigint arithmetic, so bounds past 2^53 keep every integer.

import { decimalOf, isInteger, num, toBigInt } from '../core/number.js';
import { builtinError, operandError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isNumber, typeName } from '../core/value.js';

function integerOperand(name, pos, value) {
  if (!isNumber(value)) {
    throw operandError(name, pos, `must be integer number but got ${typeName(value)}`);
  }
  if (!isInteger(value)) {
    throw operandError(name, pos, 'must be integer number but got floating-point number');
  }
  return toBigInt(value);
}

function walk(name, args, step) {
  const from = integerOperand(name, 1, args[0]);
  const to = integerOperand(name, 2, args[1]);
  if (from === null || to === null) throw builtinError(name, 'range is too large');
  const stride = to >= from ? step : -step;
  const count = Number((to >= from ? to - from : from - to) / step) + 1;
  const out = new Array(count);
  let current = from;
  for (let i = 0; i < count; i++) {
    out[i] = num(current);
    current += stride;
  }
  return arrayOf(out);
}

function range(args) {
  return walk('numbers.range', args, 1n);
}

function rangeStep(args) {
  integerOperand('numbers.range_step', 1, args[0]);
  integerOperand('numbers.range_step', 2, args[1]);
  const stepValue = args[2];
  if (!isNumber(stepValue)) {
    throw operandError('numbers.range_step', 3, `must be integer number but got ${typeName(stepValue)}`);
  }
  const step = isInteger(stepValue) ? toBigInt(stepValue) : null;
  if (step === null) {
    // A positive integer past the digit cap exceeds any span the bounds can name: just [a].
    if (isInteger(stepValue) && decimalOf(stepValue).sign > 0) {
      const from = integerOperand('numbers.range_step', 1, args[0]);
      integerOperand('numbers.range_step', 2, args[1]);
      return arrayOf([num(from)]);
    }
    throw builtinError('numbers.range_step', 'step must be a positive integer');
  }
  if (step <= 0n) throw builtinError('numbers.range_step', 'step must be a positive integer');
  return walk('numbers.range_step', args, step);
}

defineBuiltin('numbers.range', { fn: range });
defineBuiltin('numbers.range_step', { fn: rangeStep });
