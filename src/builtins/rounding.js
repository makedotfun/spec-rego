// L039-rounding: abs, ceil, floor, round. Its row is in DESIGN.md "Leaves".
//
// OPA's rounding builtins (topdown/arithmetic.go: builtinAbs, builtinCeil, builtinFloor, builtinRound) take one
// number operand: abs drops the sign, ceil/floor go to the nearest integer above/below, and round goes to the
// nearest integer with halves away from zero (Go's math.Round). The catalogue declares the operand `number`, so
// any other type is an eval_type_error naming the operand. Values here are exact decimals (core/number.js), so
// the integer each builtin lands on is computed from the number's own digits, never through a double.

import { decimalOf, num } from '../core/number.js';
import { operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isNumber } from '../core/value.js';

// The exact decimal of the one operand, or the operand type error OPA raises for a non-number.
function operand(name, [value]) {
  if (!isNumber(value)) throw operandTypeError(name, 1, value, 'number');
  return decimalOf(value);
}

// The magnitude's integer part and fraction digits: value = sign x 0.digits x 10^exp, so the integer part is
// the first `exp` digits (padded with zeros) and what follows is the fraction; a non-positive exp puts zeros
// between the point and the first significant digit.
function split(d) {
  const exp = Number(d.exp);
  if (exp <= 0) return { whole: 0n, frac: d.digits, leadZeros: -exp };
  const whole = BigInt(d.digits.slice(0, exp).padEnd(exp, '0') || '0');
  return { whole, frac: d.digits.slice(exp), leadZeros: 0 };
}

// Whether the fraction is nonzero, and whether it reaches a half (first fraction digit 5 or more).
function fraction({ frac, leadZeros }) {
  if (frac === '') return { nonzero: false, half: false };
  return { nonzero: true, half: leadZeros === 0 && frac[0] >= '5' };
}

function abs(args) {
  const d = operand('abs', args);
  if (d.sign === 0) return num(0n);
  const exp = Number(d.exp);
  let text;
  if (exp <= 0) text = `0.${'0'.repeat(-exp)}${d.digits}`;
  else if (exp >= d.digits.length) text = d.digits + '0'.repeat(exp - d.digits.length);
  else text = `${d.digits.slice(0, exp)}.${d.digits.slice(exp)}`;
  return num(text);
}

// The integer `name` lands on: the magnitude pushed one away from zero when `pushes` says the fraction does
// that, then the sign applied; ceil of a negative and floor of a positive never push.
function rounded(name, args, pushes) {
  const d = operand(name, args);
  if (d.sign === 0) return num(0n);
  const parts = split(d);
  const whole = pushes(d.sign, fraction(parts)) ? parts.whole + 1n : parts.whole;
  return num(BigInt(d.sign) * whole);
}

defineBuiltin('abs', { fn: abs });
defineBuiltin('ceil', { fn: (args) => rounded('ceil', args, (sign, f) => sign > 0 && f.nonzero) });
defineBuiltin('floor', { fn: (args) => rounded('floor', args, (sign, f) => sign < 0 && f.nonzero) });
defineBuiltin('round', { fn: (args) => rounded('round', args, (_sign, f) => f.half) });
