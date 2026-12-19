// L039-rounding: abs, ceil, floor, round. Its row is in DESIGN.md "Leaves".
//
// OPA's arithmetic (topdown/arithmetic.go) works in the narrowest representation that holds the operand exactly,
// as L038-arith does for the binary operators: an integer value (a plain integer literal, or a fraction or
// exponent form of one: `2.0`, `1e3`) is a big integer, exact however many digits it has, and anything else is a
// big.Float of 64 bits' precision. So ceil of a 30-digit integer keeps every digit, while ceil of a 30-digit
// fraction first rounds the operand to 64 bits and only then rounds up: a fraction that close to an integer from
// below can already be that integer as a float, and floor answers it too. The float helpers are L038's
// (arith/bigfloat.js, arith/format.js): parseFloat is NumberToFloat, floatText is FloatToNumber, which is how
// abs writes a non-integer result (`abs(-1.50)` is `1.5`, `abs(-1e-7)` is `1e-07`).
//
// ceil and floor truncate the float toward zero and step one further only when the float still has a fraction
// and the direction needs it, so a negative fraction above -1 ceils to 0 and floors to -1. round is half away
// from zero, as OPA writes it: half is added to a positive operand and subtracted from a negative one, at the
// float's 64-bit precision, and the sum is truncated toward zero (`round(2.5)` is 3, `round(-2.5)` is -3, and
// `round(-0.4)` is 0, never -0). A non-number operand is refused with eval_type_error; whether that stops the
// query or only leaves the call undefined is the evaluator's business (DESIGN.md "Builtin errors").

import { num, toBigInt } from '../core/number.js';
import { operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isNumber } from '../core/value.js';
import { add, isIntFloat, parseFloat, sub } from './arith/bigfloat.js';
import { floatText } from './arith/format.js';

// builtins.NumberToInt: an integer literal exactly, or a fraction or exponent form of an integer value; else null.
function integerOf(n) {
  if (/^-?[0-9]+$/.test(n.text)) return BigInt(n.text);
  return toBigInt(n);
}

function operand(name, [value]) {
  if (!isNumber(value)) throw operandTypeError(name, 1, value, 'number');
  return value;
}

// The float `f` truncated toward zero, as a bigint (big.Float.Int).
function truncInt(f) {
  const mag = f.e >= 0 ? f.m << BigInt(f.e) : f.m >> BigInt(-f.e);
  return f.neg ? -mag : mag;
}

function abs(args) {
  const n = operand('abs', args);
  const i = integerOf(n);
  if (i !== null) return num(i < 0n ? -i : i);
  return num(floatText({ ...parseFloat(n.text), neg: false }));
}

// ceil when `up`, floor otherwise: the integer operand stands; a float truncates toward zero and steps further
// only for a fraction on the side the direction moves away from zero.
function directed(name, up, args) {
  const n = operand(name, args);
  const i = integerOf(n);
  if (i !== null) return num(i);
  const f = parseFloat(n.text);
  const t = truncInt(f);
  if (isIntFloat(f) || f.neg === up) return num(t);
  return num(up ? t + 1n : t - 1n);
}

const HALF = { neg: false, m: 1n, e: -1, prec: 53 };

function round(args) {
  const n = operand('round', args);
  const i = integerOf(n);
  if (i !== null) return num(i);
  const f = parseFloat(n.text);
  return num(truncInt(f.neg ? sub(f, HALF) : add(f, HALF)));
}

defineBuiltin('abs', { fn: abs });
defineBuiltin('ceil', { fn: (args) => directed('ceil', true, args) });
defineBuiltin('floor', { fn: (args) => directed('floor', false, args) });
defineBuiltin('round', { fn: round });
