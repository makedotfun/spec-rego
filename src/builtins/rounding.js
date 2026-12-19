// L039-rounding: abs, ceil, floor, round. Its row is in DESIGN.md "Leaves".
//
// OPA's four (topdown/arithmetic.go, on builtins.NumberToFloat) read the operand as a Go big.Float of 64 bits
// (the arithmetic leaf's parseFloat), never as the exact decimal: a 40-digit integer has already lost digits
// to the float before any of the four sees it. abs answers FloatToNumber of the float with its sign cleared
// (the arithmetic leaf's floatText). ceil, floor and round answer an integer of the float's exact value: ceil
// the least integer not below it, floor the greatest not above it, round the nearest, a half away from zero
// (round of -0.5 is -1, of -0.4 is 0). An integer result is its digits; a zero result is "0", never "-0".
//
// A non-number operand is refused in OPA's words by core/operands.js, as with every builtin; whether the
// refusal stops the query is the evaluator's business, never this leaf's.

import { num } from '../core/number.js';
import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { parseFloat } from './arith/bigfloat.js';
import { floatText } from './arith/format.js';

// The integer `mode` makes of the float f's exact value, as a signed bigint: f is m x 2^e (m non-negative),
// so past the binary point the three modes differ only in what they do with the dropped remainder.
function integerOf(f, mode) {
  if (f.m === 0n) return 0n;
  let mag;
  if (f.e >= 0) {
    mag = f.m << BigInt(f.e);
  } else {
    const k = BigInt(-f.e);
    const whole = f.m >> k;
    const rem = f.m & ((1n << k) - 1n);
    mag = whole;
    if (rem !== 0n) {
      if (mode === 'ceil' && !f.neg) mag = whole + 1n;
      if (mode === 'floor' && f.neg) mag = whole + 1n;
      if (mode === 'round' && rem * 2n >= 1n << k) mag = whole + 1n;
    }
  }
  return f.neg ? -mag : mag;
}

const ofNumber = (name, f) => ({
  fn: ([n]) => f(parseFloat(operandOf(name, 1, n, 'number').text)),
});

defineBuiltin('abs', ofNumber('abs', (f) => num(floatText({ ...f, neg: false }))));
defineBuiltin('ceil', ofNumber('ceil', (f) => num(integerOf(f, 'ceil'))));
defineBuiltin('floor', ofNumber('floor', (f) => num(integerOf(f, 'floor'))));
defineBuiltin('round', ofNumber('round', (f) => num(integerOf(f, 'round'))));
