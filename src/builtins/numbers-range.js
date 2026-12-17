// L040-numbers-range: numbers.range, numbers.range_step. Its row is in DESIGN.md "Leaves".
//
// OPA's v1/topdown/numbers.go (builtinNumbersRange, builtinNumbersRangeStep, generateCheapRange,
// generateRange), copyright The OPA Authors, Apache License 2.0 (NOTICE.md). Both ends are
// integers of any size (BigIntOperand); the range climbs from x to y when x <= y and descends
// from x to y when x > y, stopping at the last value that has not passed y. A step of zero or
// less is refused; OPA prefixes its own error text, so the message repeats the name.

import { num, toBigInt } from '../core/number.js';
import { builtinError, operandError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isNumber } from '../core/value.js';

function intOperand(name, pos, value) {
  if (!isNumber(value)) throw operandTypeError(name, pos, value, 'integer');
  const result = toBigInt(value);
  if (result === null) {
    throw operandError(name, pos, 'must be integer number but got floating-point number');
  }
  return result;
}

function generate(name, x, y, step) {
  if (step <= 0n) throw builtinError(name, `${name}: step must be a positive integer`);
  const out = [];
  if (x <= y) {
    for (let i = x; i <= y; i += step) out.push(num(i.toString()));
  } else {
    for (let i = x; i >= y; i -= step) out.push(num(i.toString()));
  }
  return arrayOf(out);
}

defineBuiltin('numbers.range', {
  fn: ([x, y]) => {
    const a = intOperand('numbers.range', 1, x);
    const b = intOperand('numbers.range', 2, y);
    return generate('numbers.range', a, b, 1n);
  },
});

defineBuiltin('numbers.range_step', {
  fn: ([x, y, step]) => {
    const name = 'numbers.range_step';
    const a = intOperand(name, 1, x);
    const b = intOperand(name, 2, y);
    const s = intOperand(name, 3, step);
    return generate(name, a, b, s);
  },
});
