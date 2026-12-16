// L039-rounding: abs, ceil, floor, round. Its row is in DESIGN.md "Leaves".
//
// OPA's topdown/builtins.go reads the operand with builtins.NumberToFloat (a big.Float of 64 bits, as L038-arith's
// parseFloat reads it) for all four: abs answers FloatToNumber of the absolute float, and ceil, floor and round
// answer the integer the float rounds to. The integer is taken from that 64-bit float, not from the exact decimal
// text, so a value past 64 bits of precision rounds as the float does. Round is half away from zero, as Go's
// math.Round: 2.5 rounds to 3 and -2.5 to -3, and a float already integral is itself. A zero keeps no sign in the
// integer answers (ceil(-0.5) is 0, not -0); abs(-0) is the float 0.

import { num } from '../core/number.js';
import { operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isNumber } from '../core/value.js';
import { parseFloat } from './arith/bigfloat.js';
import { floatText } from './arith/format.js';

// The operand of `name` as OPA's 64-bit big.Float, or its type error.
function operand(name, [a]) {
  if (!isNumber(a)) throw operandTypeError(name, 1, a, 'number');
  return parseFloat(a.text);
}

// The integer part of the float f, truncated toward zero, and whether a fraction was dropped.
function truncated(f) {
  if (f.m === 0n) return { int: 0n, fraction: false };
  if (f.e >= 0) return { int: (f.neg ? -1n : 1n) * (f.m << BigInt(f.e)), fraction: false };
  const shift = BigInt(-f.e);
  const mag = f.m >> shift;
  return { int: f.neg ? -mag : mag, fraction: (f.m & ((1n << shift) - 1n)) !== 0n };
}

// Whether the dropped fraction of f is at least half an integer: the bit just below the integer part is set.
function atLeastHalf(f) {
  if (f.m === 0n || f.e >= 0) return false;
  const shift = BigInt(-f.e);
  return ((f.m >> (shift - 1n)) & 1n) === 1n;
}

function ceil(args) {
  const f = operand('ceil', args);
  const { int, fraction } = truncated(f);
  return num(fraction && !f.neg ? int + 1n : int);
}

function floor(args) {
  const f = operand('floor', args);
  const { int, fraction } = truncated(f);
  return num(fraction && f.neg ? int - 1n : int);
}

function round(args) {
  const f = operand('round', args);
  const { int } = truncated(f);
  if (!atLeastHalf(f)) return num(int);
  return num(f.neg ? int - 1n : int + 1n);
}

function abs(args) {
  const f = operand('abs', args);
  return num(floatText({ ...f, neg: false }));
}

defineBuiltin('abs', { fn: abs });
defineBuiltin('ceil', { fn: ceil });
defineBuiltin('floor', { fn: floor });
defineBuiltin('round', { fn: round });
