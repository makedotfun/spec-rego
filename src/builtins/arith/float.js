// Binary floating point as Go's math/big Float does it (rounding mode ToNearestEven), for L038-arith: OPA's
// arithmetic falls back to big.Float when an operand is not an integer (topdown/arithmetic.go), and the number it
// answers is that Float's text (builtins.FloatToNumber). A Float here is {neg, mant, exp, prec}: the value is
// (-1)^neg x mant x 2^exp, mant a bigint (0n for zero, which keeps its sign as Go's does), prec the mantissa's bits.
// Every operation rounds its exact result once to the precision Go would give the receiver.

const bitLength = (n) => (n === 0n ? 0 : n.toString(2).length);

/** A Float of `mant` x 2^`exp` rounded to `prec` bits; `sticky` says a nonzero remainder lies below `mant`. */
export function makeFloat(neg, mant, exp, prec, sticky = false) {
  if (mant === 0n) return { neg, mant: 0n, exp: 0, prec };
  let m = mant;
  let e = exp;
  const shift = bitLength(m) - prec;
  if (shift > 0) {
    const big = BigInt(shift);
    const rest = m & ((1n << big) - 1n);
    const half = 1n << (big - 1n);
    m >>= big;
    e += shift;
    const above = rest > half || (rest === half && sticky);
    if (above || (rest === half && !sticky && (m & 1n) === 1n)) m += 1n;
  }
  while (m > 0n && (m & 1n) === 0n) {
    m >>= 1n;
    e += 1;
  }
  return { neg, mant: m, exp: e, prec };
}

/** The Float of the unsigned integer `n` at `prec` bits (Go's SetUint64 and SetInt). */
export const floatOfInt = (n, prec) => makeFloat(n < 0n, n < 0n ? -n : n, 0, prec);

const isZero = (x) => x.mant === 0n;

function aligned(x, y) {
  const e = Math.min(x.exp, y.exp);
  const sx = x.mant << BigInt(x.exp - e);
  const sy = y.mant << BigInt(y.exp - e);
  return { e, a: x.neg ? -sx : sx, b: y.neg ? -sy : sy };
}

/** x + y at `prec` bits. A zero sum is +0 unless both operands are -0 (Go, ToNearestEven). */
export function addFloat(x, y, prec) {
  if (isZero(x) && isZero(y)) return { neg: x.neg && y.neg, mant: 0n, exp: 0, prec };
  const { e, a, b } = aligned(x, y);
  const s = a + b;
  if (s === 0n) return { neg: false, mant: 0n, exp: 0, prec };
  return makeFloat(s < 0n, s < 0n ? -s : s, e, prec);
}

/** x - y at `prec` bits. */
export const subFloat = (x, y, prec) => addFloat(x, { ...y, neg: !y.neg }, prec);

/** x * y at `prec` bits. */
export function mulFloat(x, y, prec) {
  return makeFloat(x.neg !== y.neg, x.mant * y.mant, x.exp + y.exp, prec);
}

/** x / y at `prec` bits, y nonzero: the quotient's leading prec + 2 bits and a sticky bit, rounded once. */
export function quoFloat(x, y, prec) {
  const neg = x.neg !== y.neg;
  if (isZero(x)) return { neg, mant: 0n, exp: 0, prec };
  const k = Math.max(0, prec + 2 + bitLength(y.mant) - bitLength(x.mant));
  const num = x.mant << BigInt(k);
  const q = num / y.mant;
  return makeFloat(neg, q, x.exp - y.exp - k, prec, num % y.mant !== 0n);
}

/** Whether `x` is an integer (Go's IsInt). */
export const isIntFloat = (x) => isZero(x) || x.exp >= 0;

const POW5_SMALL = 27;

/** 5^n as Go's Float.pow5 builds it, at `prec` bits: exact up to 5^27, then squarings at prec + 64 bits. */
export function pow5(n, prec) {
  if (n <= POW5_SMALL) return floatOfInt(5n ** BigInt(n), prec);
  let z = floatOfInt(5n ** BigInt(POW5_SMALL), prec);
  let f = floatOfInt(5n, prec + 64);
  for (let rest = n - POW5_SMALL; rest > 0; rest = Math.floor(rest / 2)) {
    if (rest % 2 === 1) z = mulFloat(z, f, prec);
    f = mulFloat(f, f, prec + 64);
  }
  return z;
}

/**
 * The Float Go's Float.SetString reads from a JSON number text at 64 bits: the digits exactly, the radix point and
 * the exponent's power of two applied exactly, then one Mul or Quo by pow5 at 128 bits (or a rounding alone).
 */
export function floatOfText(text) {
  const m = /^(-?)([0-9]+)(?:\.([0-9]+))?(?:[eE]([+-]?[0-9]+))?$/.exec(text);
  const neg = m[1] === '-';
  const frac = m[3] ?? '';
  const digits = BigInt(m[2] + frac);
  const exp10 = Number(m[4] ?? '0') - frac.length;
  if (digits === 0n) return { neg, mant: 0n, exp: 0, prec: 64 };
  const z = { neg, mant: digits, exp: exp10, prec: 64 };
  if (exp10 === 0) return makeFloat(neg, digits, 0, 64);
  const p = pow5(Math.abs(exp10), 128);
  return exp10 < 0 ? quoFloat(z, p, 64) : mulFloat(z, p, 64);
}
