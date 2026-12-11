// The 64-bit binary float OPA's arithmetic computes in (topdown/arithmetic.go over math/big with
// precision 64, rounding to nearest even), and the text a computed number prints as.
//
// A float here is {neg, mant, exp}: the value is (neg ? -1 : 1) * mant * 2^(exp-63), mant a bigint in
// [2^63, 2^64), or mant 0 for a signed zero. Operands are read from
// their decimal text exactly as big.ParseFloat(text, 10, 64, ToNearestEven) reads them; each operation
// rounds its exact result to 64 bits. The text of a result follows OPA: an integer-valued float prints
// as the shortest decimal that reads back as the same float, in plain form (big.Float Text('f', -1));
// any other float prints in Go's %g form of its shortest digits (Text('g', -1): exponent form outside
// [1e-4, 1e6)).

import { decimalOf } from '../../core/number.js';

const TWO64 = 1n << 64n;
const ZERO = Object.freeze({ neg: false, mant: 0n, exp: 0 });

function bitLen(n) {
  return n.toString(2).length;
}

// Rounds the positive value m * 2^e (m > 0), plus a sticky epsilon in [0, 2^e) when `sticky` holds,
// to a 64-bit float of the given sign. Callers with sticky pass m of at least 65 bits, so the epsilon
// is below one unit of the last kept bit's neighbour and the tie rule below is exact.
function round64(neg, m, e, sticky) {
  const bl = bitLen(m);
  let exp = e + bl - 1;
  const shift = bl - 64;
  let mant;
  if (shift > 0) {
    mant = m >> BigInt(shift);
    const dropped = m - (mant << BigInt(shift));
    const half = 1n << BigInt(shift - 1);
    if (dropped > half || (dropped === half && (sticky || (mant & 1n) === 1n))) mant += 1n;
    if (mant === TWO64) {
      mant >>= 1n;
      exp += 1;
    }
  } else {
    mant = m << BigInt(-shift);
  }
  return { neg, mant, exp };
}

// A wide float for exponents too large for exact powers of ten: {m, e, sticky} with m of `bits` bits,
// the value in [m * 2^e, (m + 1) * 2^e). Only multiplication and division by an exact power of ten are
// needed, at 400 bits, so the final 64-bit rounding is exact outside a 2^-336 boundary coincidence.
function normWide(m, e, sticky, bits) {
  const bl = bitLen(m);
  if (bl > bits) {
    const sh = BigInt(bl - bits);
    const kept = m >> sh;
    return { m: kept, e: e + bl - bits, sticky: sticky || m - (kept << sh) > 0n };
  }
  return { m: m << BigInt(bits - bl), e: e - (bits - bl), sticky };
}

function mulWide(a, b, bits) {
  return normWide(a.m * b.m, a.e + b.e, a.sticky || b.sticky, bits);
}

function pow10Wide(k, bits) {
  let result = normWide(1n, 0, false, bits);
  let base = normWide(10n, 0, false, bits);
  let rest = k;
  while (rest > 0n) {
    if ((rest & 1n) === 1n) result = mulWide(result, base, bits);
    rest >>= 1n;
    if (rest > 0n) base = mulWide(base, base, bits);
  }
  return result;
}

function divWide(a, b, bits) {
  const scaled = a.m << BigInt(bits + 2);
  const q = scaled / b.m;
  const r = scaled - q * b.m;
  return normWide(q, a.e - b.e - bits - 2, a.sticky || r > 0n, bits);
}

// The 64-bit float nearest the exact decimal value digits * 10^t (digits > 0), t any bigint.
function decimalTo64(neg, digits, t) {
  if (t >= 0n && t <= 20000n) return round64(neg, digits * 10n ** t, 0, false);
  if (t < 0n && t >= -20000n) {
    const p = 10n ** -t;
    const s = Math.max(0, bitLen(p) + 160 - bitLen(digits));
    const scaled = digits << BigInt(s);
    const q = scaled / p;
    return round64(neg, q, -s, scaled - q * p > 0n);
  }
  const bits = 400;
  const d = normWide(digits, 0, false, bits);
  const p = pow10Wide(t < 0n ? -t : t, bits);
  const v = t < 0n ? divWide(d, p, bits) : mulWide(d, p, bits);
  return round64(neg, v.m, v.e, v.sticky);
}

/** The 64-bit float of the RegoNumber `n`, as OPA reads the operand. */
export function prec64Of(n) {
  const d = decimalOf(n);
  if (d.sign === 0) return n.text[0] === '-' ? { neg: true, mant: 0n, exp: 0 } : ZERO;
  return decimalTo64(d.sign < 0, BigInt(d.digits), d.exp - BigInt(d.digits.length));
}

function negF(f) {
  return { neg: !f.neg, mant: f.mant, exp: f.exp };
}

// |a| against |b|: -1, 0 or 1.
function compareMagnitude(a, b) {
  if (a.exp !== b.exp) return a.exp < b.exp ? -1 : 1;
  if (a.mant === b.mant) return 0;
  return a.mant < b.mant ? -1 : 1;
}

function addMagnitudes(a, b) {
  const diff = a.exp - b.exp;
  if (diff > 130) return a;
  if (diff < -130) return b;
  const e = Math.min(a.exp, b.exp) - 63;
  const m = (a.mant << BigInt(a.exp - Math.min(a.exp, b.exp)))
    + (b.mant << BigInt(b.exp - Math.min(a.exp, b.exp)));
  return round64(a.neg, m, e, false);
}

function subMagnitudes(big, small) {
  const diff = big.exp - small.exp;
  if (diff > 130) return big;
  const e = small.exp - 63;
  const m = (big.mant << BigInt(diff)) - small.mant;
  return round64(big.neg, m, e, false);
}

function addSub(a, b, subtract) {
  if (a.mant === 0n && b.mant === 0n) {
    // A zero sum keeps its sign only when both sides agree on it, as big.Float adds signed zeros.
    return { neg: subtract ? a.neg && !b.neg : a.neg && b.neg, mant: 0n, exp: 0 };
  }
  if (a.mant === 0n) return subtract ? negF(b) : b;
  if (b.mant === 0n) return a;
  const bb = subtract ? negF(b) : b;
  if (a.neg === bb.neg) return addMagnitudes(a, bb);
  const cmp = compareMagnitude(a, bb);
  if (cmp === 0) return ZERO;
  return cmp > 0 ? subMagnitudes(a, bb) : subMagnitudes(bb, a);
}

/** a + b in 64-bit precision. */
export const addF = (a, b) => addSub(a, b, false);

/** a - b in 64-bit precision. */
export const subF = (a, b) => addSub(a, b, true);

/** a * b in 64-bit precision. */
export function mulF(a, b) {
  if (a.mant === 0n || b.mant === 0n) return { neg: a.neg !== b.neg, mant: 0n, exp: 0 };
  return round64(a.neg !== b.neg, a.mant * b.mant, a.exp + b.exp - 126, false);
}

/** a / b in 64-bit precision; b is not zero. */
export function divF(a, b) {
  if (a.mant === 0n) return { neg: a.neg !== b.neg, mant: 0n, exp: 0 };
  const scaled = a.mant << 128n;
  const q = scaled / b.mant;
  return round64(a.neg !== b.neg, q, a.exp - b.exp - 128, scaled - q * b.mant > 0n);
}

/** Whether the float's value is an integer. */
export function isIntF(f) {
  if (f.mant === 0n) return true;
  if (f.exp >= 63) return true;
  if (f.exp < 0) return false;
  return (f.mant & ((1n << BigInt(63 - f.exp)) - 1n)) === 0n;
}

function intText(f) {
  const sign = f.neg ? '-' : '';
  if (f.exp < 63) return sign + (f.mant >> BigInt(63 - f.exp)).toString();
  const s = BigInt(f.exp - 63);
  const value = f.mant << s;
  const spacing = 1n << s;
  const total = value.toString().length;
  for (let d = 1; d <= Math.min(25, total); d += 1) {
    const step = 10n ** BigInt(total - d);
    const near = (value + step / 2n) / step;
    let best = null;
    for (const cand of [near - 1n, near, near + 1n]) {
      if (cand < 1n) continue;
      const p = cand * step;
      const twice = 2n * p;
      const inside = (twice > 2n * value - spacing && twice < 2n * value + spacing)
        || ((twice === 2n * value - spacing || twice === 2n * value + spacing) && (f.mant & 1n) === 0n);
      if (!inside) continue;
      const dist = p > value ? p - value : value - p;
      if (best === null || dist < best.dist
        || (dist === best.dist && (cand & 1n) === 0n && (best.cand & 1n) === 1n)) {
        best = { cand, p, dist };
      }
    }
    if (best !== null) return sign + best.p.toString();
  }
  return sign + value.toString();
}

// Compares D * 10^k against M * 2^s (D, M positive bigints; k, s integers): -1, 0 or 1.
function cmpDecimalPow2(d, k, m, s) {
  let lhs = d;
  let rhs = m;
  const d2 = k - s;
  if (d2 > 0) lhs <<= BigInt(d2);
  else if (d2 < 0) rhs <<= BigInt(-d2);
  if (k > 0) lhs *= 5n ** BigInt(k);
  else if (k < 0) rhs *= 5n ** BigInt(-k);
  if (lhs === rhs) return 0;
  return lhs < rhs ? -1 : 1;
}

// The decimal point position of f: the dp with 10^(dp-1) <= |f| < 10^dp.
function decimalPoint(f) {
  let dp = Math.floor(f.exp * 0.3010299956639812) + 1;
  while (cmpDecimalPow2(1n, dp, f.mant, f.exp - 63) <= 0) dp += 1;
  while (cmpDecimalPow2(1n, dp - 1, f.mant, f.exp - 63) > 0) dp -= 1;
  return dp;
}

// The shortest decimal reading back as f: {digits, dp} with value 0.digits * 10^dp, digits carrying
// no leading or trailing zero. The fewest digits first, then the closest, a tie to the even last digit,
// as Go's shortest form chooses.
function shortestDigits(f) {
  const s = f.exp - 63;
  const dp = decimalPoint(f);
  for (let d = 1; d <= 25; d += 1) {
    const k = dp - d;
    let num = f.mant;
    let den = 1n;
    if (s >= 0) num <<= BigInt(s);
    else den <<= BigInt(-s);
    if (k >= 0) den *= 10n ** BigInt(k);
    else num *= 10n ** BigInt(-k);
    const near = (2n * num + den) / (2n * den);
    let best = null;
    for (const cand of [near - 1n, near, near + 1n]) {
      if (cand < 1n) continue;
      const lo = cmpDecimalPow2(cand, k, 2n * f.mant - 1n, s - 1);
      const hi = cmpDecimalPow2(cand, k, 2n * f.mant + 1n, s - 1);
      const even = (f.mant & 1n) === 0n;
      if (!(lo > 0 || (lo === 0 && even)) || !(hi < 0 || (hi === 0 && even))) continue;
      const dist = cand * den > num ? cand * den - num : num - cand * den;
      if (best === null || dist < best.dist
        || (dist === best.dist && (cand & 1n) === 0n && (best.cand & 1n) === 1n)) {
        best = { cand, dist };
      }
    }
    if (best !== null) {
      if (best.cand === 10n ** BigInt(d)) return { digits: '1', dp: dp + 1 };
      return { digits: best.cand.toString(), dp };
    }
  }
  return { digits: '1', dp };
}

// Go's %g form of the shortest digits: exponent form outside [1e-4, 1e6), plain inside it.
function gText(f) {
  const { digits, dp } = shortestDigits(f);
  const exp = dp - 1;
  let body;
  if (exp < -4 || exp >= 6) {
    const frac = digits.length > 1 ? `.${digits.slice(1)}` : '';
    body = `${digits[0]}${frac}e${exp < 0 ? '-' : '+'}${String(Math.abs(exp)).padStart(2, '0')}`;
  } else if (dp <= 0) {
    body = `0.${'0'.repeat(-dp)}${digits}`;
  } else if (dp >= digits.length) {
    body = digits + '0'.repeat(dp - digits.length);
  } else {
    body = `${digits.slice(0, dp)}.${digits.slice(dp)}`;
  }
  return f.neg ? `-${body}` : body;
}

/** The number text of the float `f`, as OPA prints a computed number. */
export function textOfF(f) {
  if (f.mant === 0n) return f.neg ? '-0' : '0';
  if (isIntF(f)) return intText(f);
  return gText(f);
}
