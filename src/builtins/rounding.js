// L039-rounding: abs, ceil, floor, round. Its row is in DESIGN.md "Leaves".
//
// OPA's v1/topdown/arithmetic.go (arithUnary, opAbs, opRound, opCeil, opFloor, arithRound,
// arithCeil, arithFloor), copyright The OPA Authors, Apache License 2.0 (NOTICE.md). A number in
// the int32 window (util.Atoi64 reads its text) answers as an integer directly; any other number
// is read as a 64-bit big.Float, rounded or truncated there, and written back as a number. abs
// keeps a float result (FloatToNumber); ceil, floor and round yield integers.

import { num } from '../core/number.js';
import { operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { add as fadd, parseFloat as parseFloatBig } from './arith/bigfloat.js';
import { floatText } from './arith/format.js';
import { isNumber } from '../core/value.js';

const MIN_SMALL = -(2n ** 31n);
const MAX_SMALL = 2n ** 31n - 1n;
const HALF = { neg: false, m: 1n, e: -1, prec: 53 };

// util.Atoi64: digits after an optional sign, a decimal point allowed when only zeros follow it, at
// most 19 characters after the sign, within the signed 64-bit range.
function atoi64(text) {
  const m = /^([+-]?)([0-9]*)(?:\.(0*))?$/.exec(text);
  if (m === null) return null;
  const length = text.length - m[1].length;
  if (length < 1 || length > 19) return null;
  const mag = m[2] === '' ? 0n : BigInt(m[2]);
  if (m[1] === '-') return mag <= 2n ** 63n ? -mag : null;
  return mag < 2n ** 63n ? mag : null;
}

function smallInt(n) {
  const x = atoi64(n.text);
  return x !== null && x >= MIN_SMALL && x <= MAX_SMALL ? x : null;
}

// big.Float.Int(nil): the integer toward zero and whether it is exact, below the value or above it.
function truncBig(f) {
  if (f.m === 0n) return { value: 0n, acc: 'exact' };
  if (f.e >= 0) {
    const mag = f.m << BigInt(f.e);
    return { value: f.neg ? -mag : mag, acc: 'exact' };
  }
  const k = BigInt(-f.e);
  const frac = f.m & ((1n << k) - 1n);
  const q = f.m >> k;
  if (frac === 0n) return { value: f.neg ? -q : q, acc: 'exact' };
  return { value: f.neg ? -q : q, acc: f.neg ? 'above' : 'below' };
}

function numberArg(name, value) {
  if (!isNumber(value)) throw operandTypeError(name, 1, value, 'number');
  return value;
}

function absOf(value) {
  const n = numberArg('abs', value);
  const small = smallInt(n);
  if (small !== null) return num(small < 0n ? -small : small);
  const x = parseFloatBig(n.text);
  return num(floatText({ neg: false, m: x.m, e: x.e, prec: x.prec }));
}

function roundOf(name, value, kind) {
  const n = numberArg(name, value);
  const small = smallInt(n);
  if (small !== null) return num(small);
  const x = parseFloatBig(n.text);
  if (kind === 'round') {
    const y = x.neg ? fadd(x, HALF, true) : fadd(x, HALF);
    return num(truncBig(y).value.toString());
  }
  const { value: whole, acc } = truncBig(x);
  if (kind === 'ceil') return num((acc === 'below' ? whole + 1n : whole).toString());
  return num((acc === 'above' ? whole - 1n : whole).toString());
}

defineBuiltin('abs', { fn: ([value]) => absOf(value) });
defineBuiltin('ceil', { fn: ([value]) => roundOf('ceil', value, 'ceil') });
defineBuiltin('floor', { fn: ([value]) => roundOf('floor', value, 'floor') });
defineBuiltin('round', { fn: ([value]) => roundOf('round', value, 'round') });
