// L039-rounding: abs, ceil, floor, round. Its row is in DESIGN.md "Leaves".
//
// OPA's topdown/arithmetic.go reads the operand as a big.Float of 64 bits (builtins.NumberToFloat), so a number
// past that precision is rounded to it before the operation, exactly as the arithmetic leaf's float path does;
// abs answers that float's absolute value in FloatToNumber's text, and ceil, floor and round answer the integer
// the float rounds to (round: to nearest, halves away from zero, as Go's math.Round does on the value).

import { num } from '../core/number.js';
import { operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isNumber } from '../core/value.js';
import { parseFloat } from './arith/bigfloat.js';
import { floatText } from './arith/format.js';

// The float {neg, m, e} as a truncated integer magnitude and whether a fraction was dropped.
function truncated(f) {
  if (f.e >= 0) return { whole: f.m << BigInt(f.e), fraction: false };
  const shift = BigInt(-f.e);
  return { whole: f.m >> shift, fraction: (f.m & ((1n << shift) - 1n)) !== 0n };
}

// Whether the dropped fraction of f is at least a half.
function atLeastHalf(f) {
  if (f.e >= 0) return false;
  const shift = BigInt(-f.e);
  return (f.m & ((1n << shift) - 1n)) >= (1n << (shift - 1n));
}

function rounding(name, [a]) {
  if (!isNumber(a)) throw operandTypeError(name, 1, a, 'number');
  const f = parseFloat(a.text);
  if (name === 'abs') return num(floatText({ ...f, neg: false }));
  const { whole, fraction } = truncated(f);
  let magnitude = whole;
  if (name === 'ceil' && !f.neg && fraction) magnitude += 1n;
  if (name === 'floor' && f.neg && fraction) magnitude += 1n;
  if (name === 'round' && atLeastHalf(f)) magnitude += 1n;
  return num(f.neg ? -magnitude : magnitude);
}

for (const name of ['abs', 'ceil', 'floor', 'round']) {
  defineBuiltin(name, { fn: (args) => rounding(name, args) });
}
