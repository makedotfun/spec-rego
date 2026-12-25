// L091-time-layout: time.format's nanoseconds operand as OPA v1.23.0 reads it (topdown/time.go tzTime): the number's
// text into a Go big.Float, which rounds it to a 64-bit mantissa (to nearest, ties to even), then Float.Int64, which
// must be exact. A number that is not then an integer, or does not fit an int64, is "timestamp too big".

import { decimalOf } from '../../core/number.js';

const MANTISSA = 64n;
const INT64_MIN = -(2n ** 63n);
const INT64_MAX = 2n ** 63n - 1n;

const bitLength = (x) => BigInt(x.toString(2).length);

// num / den rounded to an integer, ties to even (num, den > 0).
function roundHalfEven(num, den) {
  const q = num / den;
  const twice = 2n * (num % den);
  if (twice > den || (twice === den && q % 2n === 1n)) return q + 1n;
  return q;
}

// |value| = num / den, rounded to 64 significant bits: [m, s] with the rounded value m / 2^s.
function round64(num, den) {
  let b = bitLength(num) - bitLength(den);
  if (b >= 0n ? num >= den << b : num << -b >= den) b += 1n;
  // Now 2^(b-1) <= num/den < 2^b; keep 64 bits from the top.
  const s = MANTISSA - b;
  return s >= 0n ? [roundHalfEven(num << s, den), s] : [roundHalfEven(num, den << -s), s];
}

/** The int64 nanoseconds (a bigint) of the RegoNumber `n`, or null where OPA says "timestamp too big". */
export function timestampOf(n) {
  const { sign, digits, exp } = decimalOf(n);
  if (sign === 0) return 0n;
  // |n| lies in [10^(exp-1), 10^exp): past 10^20 it is beyond an int64, under 0.01 it rounds to no integer.
  if (exp > 20n || exp < -1n) return null;
  const shift = exp - BigInt(digits.length);
  const num = BigInt(digits) * (shift > 0n ? 10n ** shift : 1n);
  const den = shift < 0n ? 10n ** -shift : 1n;
  const [m, s] = round64(num, den);
  if (s > 0n && m % (1n << s) !== 0n) return null;
  const magnitude = s > 0n ? m >> s : m << -s;
  const value = sign < 0 ? -magnitude : magnitude;
  return value < INT64_MIN || value > INT64_MAX ? null : value;
}
