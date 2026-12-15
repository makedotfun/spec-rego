// L039-rounding: abs, ceil, floor, round. Its row is in DESIGN.md "Leaves".
//
// OPA's abs (topdown/arithmetic.go: builtinAbs) is the absolute value, exact at any precision: the digits are
// untouched and only the sign goes, so abs(-123456789012345678901234567890.5) loses nothing. ceil, floor and
// round (topdown/builtins.go: builtinCeil, builtinFloor, builtinRound) are not exact: OPA reads the operand
// with strconv.ParseFloat(_, 64) and answers math.Ceil / math.Floor / math.Round of that float64, printed with
// strconv.FormatFloat(_, 'f', -1, 64). So they round the nearest double, not the written decimal:
// round(0.49999999999999998) is 1 because that text's nearest double is 0.5, and round of a 30-digit integer
// answers the double's integer, trailing digits and all. math.Round rounds half away from zero (round(-1.5) is
// -2), where JavaScript's Math.round rounds half towards +Infinity, so the sign is taken out first. A magnitude
// past float64's range is ParseFloat's range error, eval_builtin_error
// `round: strconv.ParseFloat: parsing "1e400": value out of range`; a magnitude too small for float64 reads as
// zero, as ParseFloat reads it. The result is an integer double, printed in full ('f' never uses an exponent),
// and a zero result keeps its sign, as FormatFloat prints math.Ceil(-0.5) as -0. A non-number operand is
// eval_type_error `<name>: operand 1 must be number but got <type>`.

import { num, toFloat } from '../core/number.js';
import { builtinError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isNumber } from '../core/value.js';

function abs([value]) {
  if (!isNumber(value)) throw operandTypeError('abs', 1, value, 'number');
  return num(value.text.startsWith('-') ? value.text.slice(1) : value.text);
}

// The operand as the float64 OPA's ParseFloat reads it as, or ParseFloat's range error past that range.
function floatOperand(name, value) {
  if (!isNumber(value)) throw operandTypeError(name, 1, value, 'number');
  const f = toFloat(value);
  if (!Number.isFinite(f)) {
    throw builtinError(name, `strconv.ParseFloat: parsing "${value.text}": value out of range`);
  }
  return f;
}

// An integer-valued double as OPA prints it: every digit, no exponent, -0 keeping its sign.
function integerNumber(f) {
  return num(Object.is(f, -0) ? '-0' : BigInt(f).toString());
}

const ceil = ([value]) => integerNumber(Math.ceil(floatOperand('ceil', value)));
const floor = ([value]) => integerNumber(Math.floor(floatOperand('floor', value)));

function round([value]) {
  const f = floatOperand('round', value);
  return integerNumber(f < 0 ? -Math.round(-f) : Math.round(f));
}

defineBuiltin('abs', { fn: abs });
defineBuiltin('ceil', { fn: ceil });
defineBuiltin('floor', { fn: floor });
defineBuiltin('round', { fn: round });
