// L039-rounding: abs, ceil, floor, round. Its row is in DESIGN.md "Leaves".
//
// OPA's arity-1 arithmetic (topdown/arithmetic.go) reads the operand as a float64 and answers
// with ast.FloatNumber of the math function: math.Abs, math.Ceil, math.Floor and math.Round
// (half away from zero). So these compute in doubles, not on the exact decimal text: a value
// past float64 range is refused, an integer past 2^53 comes back as the nearest double, and
// ceil(1.0000000000000001) is 1 because that text is the double 1. The result text is Go's
// strconv.FormatFloat(f, 'f', -1, 64): the shortest digits that read back as the same double,
// written without an exponent, so round(1e21) is 1000000000000000000000 and abs(-1e-7) is
// 0.0000001. A signed zero keeps its sign where math does: ceil(-0.5) and round(-0.4) are -0,
// floor(0.5) and abs(-0) are 0. Any other operand is the operand type error in OPA's words;
// whether that stops the query or leaves the call undefined is the evaluator's business.

import { num, toFloat } from '../core/number.js';
import { builtinError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isNumber } from '../core/value.js';

/** Go's strconv.FormatFloat(f, 'f', -1, 64) for a finite double f. */
function floatText(f) {
  if (f === 0) return Object.is(f, -0) ? '-0' : '0';
  const sign = f < 0 ? '-' : '';
  const [mantissa, exponent] = Math.abs(f).toExponential().split('e');
  const digits = mantissa.replace('.', '').replace(/0+$/, '');
  const exp = Number(exponent);
  if (exp >= 0) {
    const whole = digits.slice(0, exp + 1).padEnd(exp + 1, '0');
    const frac = digits.slice(exp + 1);
    return `${sign}${whole}${frac === '' ? '' : `.${frac}`}`;
  }
  return `${sign}0.${'0'.repeat(-exp - 1)}${digits}`;
}

/** Go's math.Round: nearest integer, halves away from zero, signed zero kept. */
function roundHalfAway(f) {
  const whole = Math.trunc(Math.abs(f));
  const rounded = Math.abs(f) - whole >= 0.5 ? whole + 1 : whole;
  return f < 0 || Object.is(f, -0) ? -rounded : rounded;
}

const OPS = {
  abs: (f) => Math.abs(f),
  ceil: (f) => Math.ceil(f),
  floor: (f) => Math.floor(f),
  round: roundHalfAway,
};

function rounding(name, [value]) {
  if (!isNumber(value)) throw operandTypeError(name, 1, value, 'number');
  const f = toFloat(value);
  if (!Number.isFinite(f)) throw builtinError(name, 'number too large');
  return num(floatText(OPS[name](f)));
}

for (const name of Object.keys(OPS)) {
  defineBuiltin(name, { fn: (args) => rounding(name, args) });
}
