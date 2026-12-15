// L039-rounding: abs, ceil, floor, round. Its row is in DESIGN.md "Leaves".
//
// OPA's topdown/arithmetic.go runs these unary operations in the narrowest representation: an int in the
// int32 window stays an int (abs of -2^31 is 2^31, the rest are the identity), and anything else goes
// through a big.Float of 64 bits of precision (builtins.NumberToFloat), so a huge integer is rounded to
// 64 significant bits before it is ceiled, floored, rounded or made positive, and the result prints as
// FloatToNumber writes it. round adds or subtracts a half (away from zero) in that precision first, then
// truncates; ceil and floor adjust the truncated integer by the accuracy of the truncation.

import { num } from '../core/number.js';
import { operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isNumber } from '../core/value.js';
import { add, parseFloat, sub } from './arith/bigfloat.js';
import { floatText } from './arith/format.js';

const MIN_SMALL = -(2n ** 31n);
const MAX_SMALL = 2n ** 31n - 1n;

// The int of the int32 window the number's text is, or null. OPA reads it with util.Atoi64 (as L038-arith
// does): digits after an optional sign, a decimal point allowed when only zeros follow it, at most 19
// characters after the sign, accumulated in a wrapping int64, so an exponent form is never small.
function smallInt(n) {
  const m = /^(-?)([0-9]+)(?:\.[0]+)?$/.exec(n.text);
  if (m === null || n.text.length - m[1].length > 19) return null;
  const x = BigInt.asIntN(64, m[1] === '-' ? -BigInt(m[2]) : BigInt(m[2]));
  if (m[1] === '-' ? x > 0n : x < 0n) return null;
  return x >= MIN_SMALL && x <= MAX_SMALL ? x : null;
}

// The integer a big.Float truncates to, and whether the float lies below, at or above it (big.Float.Int's
// accuracy: Below when the integer is under the float, Above when it is over it).
function truncate(f) {
  if (f.m === 0n) return { i: 0n, acc: 0 };
  let mag;
  let exact = true;
  if (f.e >= 0) {
    mag = f.m << BigInt(f.e);
  } else {
    const shift = BigInt(-f.e);
    mag = f.m >> shift;
    exact = f.m === mag << shift;
  }
  const i = f.neg ? -mag : mag;
  const acc = exact ? 0 : f.neg ? 1 : -1;
  return { i, acc };
}

const HALF = parseFloat('0.5', 53);

const FLOAT_OPS = {
  abs: (f) => num(floatText({ ...f, neg: false })),
  ceil: (f) => {
    const { i, acc } = truncate(f);
    return num(acc < 0 ? i + 1n : i);
  },
  floor: (f) => {
    const { i, acc } = truncate(f);
    return num(acc > 0 ? i - 1n : i);
  },
  round: (f) => num(truncate(f.neg ? sub(f, HALF) : add(f, HALF)).i),
};

function unary(name, [a]) {
  if (!isNumber(a)) throw operandTypeError(name, 1, a, 'number');
  const x = smallInt(a);
  if (x !== null) return num(name === 'abs' && x < 0n ? -x : x);
  return FLOAT_OPS[name](parseFloat(a.text));
}

defineBuiltin('abs', { fn: (args) => unary('abs', args) });
defineBuiltin('ceil', { fn: (args) => unary('ceil', args) });
defineBuiltin('floor', { fn: (args) => unary('floor', args) });
defineBuiltin('round', { fn: (args) => unary('round', args) });
