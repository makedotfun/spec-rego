// L039-rounding: abs, ceil, floor, round. Its row is in DESIGN.md "Leaves".
//
// OPA's topdown/arithmetic.go reads the operand as a big.Float of 64 bits (builtins.NumberToFloat), so a number
// past that precision is rounded to it before the operation, exactly as the arithmetic leaf's float path does;
// abs answers that float's absolute value in FloatToNumber's text, and ceil, floor and round answer the integer
// the float rounds to (round: a half added to the magnitude in float arithmetic, then truncated).

import { num } from '../core/number.js';
import { operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isNumber } from '../core/value.js';
import { add as fadd, parseFloat } from './arith/bigfloat.js';
import { floatText } from './arith/format.js';

// The float {neg, m, e} as a truncated integer magnitude and whether a fraction was dropped.
function truncated(f) {
  if (f.e >= 0) return { whole: f.m << BigInt(f.e), fraction: false };
  const shift = BigInt(-f.e);
  return { whole: f.m >> shift, fraction: (f.m & ((1n << shift) - 1n)) !== 0n };
}

// OPA's round adds a half to the magnitude in 64-bit float arithmetic (x + 0.5, or x - 0.5 below zero) and
// truncates, so the addition's own nearest-even rounding decides values a hair below a half.
const HALF = { neg: false, m: 1n, e: -1, prec: 64 };

function rounding(name, [a]) {
  if (!isNumber(a)) throw operandTypeError(name, 1, a, 'number');
  const f = parseFloat(a.text);
  if (name === 'abs') return num(floatText({ ...f, neg: false }));
  const { whole, fraction } = truncated(name === 'round' ? fadd({ ...f, neg: false }, HALF) : f);
  let magnitude = whole;
  if (name === 'ceil' && !f.neg && fraction) magnitude += 1n;
  if (name === 'floor' && f.neg && fraction) magnitude += 1n;
  return num(f.neg ? -magnitude : magnitude);
}

for (const name of ['abs', 'ceil', 'floor', 'round']) {
  defineBuiltin(name, { fn: (args) => rounding(name, args) });
}
