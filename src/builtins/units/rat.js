// L080-units: exact rationals for units.parse, as Go's math/big.Rat.SetString and
// Rat.FloatString(10) compute them. A rational is {n, d} with d positive; the fraction need not
// be reduced because divisibility by d is the integer test and FloatString divides directly.

import { parseDecimal } from './number-range.js';

const SCALE = 10000000000n;
const MANY = 1000000;

/** Go big.Rat.SetString on a decimal mantissa, or null when it refuses. */
export function parseRat(text) {
  const parsed = parseDecimal(text);
  if (parsed === null) return null;
  const e10 = parsed.exp - parsed.fracLen;
  if (e10 > MANY || e10 < -MANY) return null;
  const mant = BigInt(parsed.digits);
  if (mant === 0n) return { n: 0n, d: 1n };
  let n = mant;
  let d = 1n;
  if (e10 > 0) n *= 10n ** BigInt(e10);
  else if (e10 < 0) d = 10n ** BigInt(-e10);
  return { n: parsed.neg ? -n : n, d };
}

/** Go big.Rat.SetFloat64(0.001), the factor of the "m" unit. */
export const MILLI = { n: 1152921504606847n, d: 1152921504606846976n };

export function multiplyRat(a, b) {
  return { n: a.n * b.n, d: a.d * b.d };
}

/** The decimal text units.parse returns: an integer without decimals, else FloatString(10). */
export function formatRat(rat) {
  const { n, d } = rat;
  if (n % d === 0n) return (n / d).toString();
  const neg = n < 0n;
  const mag = neg ? -n : n;
  let q = mag / d;
  const rem = mag % d;
  const scaled = rem * SCALE;
  let frac = scaled / d;
  const rest = scaled % d;
  if (rest * 2n >= d) {
    frac += 1n;
    if (frac >= SCALE) {
      q += 1n;
      frac -= SCALE;
    }
  }
  return `${neg ? '-' : ''}${q}.${frac.toString().padStart(10, '0')}`;
}
