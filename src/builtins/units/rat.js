// L080-units: Go's math/big.Rat as units.parse uses it: a rational from a decimal amount, times the unit's
// rational, and its text as ast.Number: the numerator when it is an integer, else FloatString(10) (ten digits after
// the point, rounded to nearest with halves away from zero).

import { decimalParts } from './extract.js';

const TEN = 10n;

const abs = (x) => (x < 0n ? -x : x);
const pow10 = (n) => TEN ** BigInt(n);

function gcd(a, b) {
  let x = abs(a);
  let y = abs(b);
  while (y !== 0n) [x, y] = [y, x % y];
  return x;
}

/** The rational of a decimal text (big.Rat.SetString), or null when it is none. */
export function ratOf(text) {
  const parts = decimalParts(text);
  if (parts === null) return null;
  if (parts.digits === '') return { n: 0n, d: 1n };
  const exp = parts.exp10;
  let n = BigInt(parts.digits);
  let d = 1n;
  if (exp >= 0) n *= pow10(exp);
  else d = pow10(-exp);
  if (parts.neg) n = -n;
  return reduce(n, d);
}

/** The rational n/d in lowest terms with a positive denominator. */
export function reduce(n, d) {
  if (n === 0n) return { n: 0n, d: 1n };
  const g = gcd(n, d);
  return { n: n / g, d: d / g };
}

// big.Rat.SetFloat64(0.001), the unit `m`: the exact value of the float64 nearest 0.001.
const MILLI = { n: 0x10624dd2f1a9fcn, d: 1n << 62n };

/** The rational `r` times the integer `k`. */
export const timesInt = (r, k) => reduce(r.n * BigInt(k), r.d);

/** The rational `r` times the rational `p`. */
export const timesRat = (r, p) => reduce(r.n * p.n, r.d * p.d);

export const milli = () => MILLI;

/** The canonical text of the rational (ast.Number(json.Number(...))): integer or FloatString(10). */
export function ratText(r) {
  if (r.d === 1n) return r.n.toString();
  const neg = r.n < 0n;
  const scaled = abs(r.n) * pow10(10);
  let q = scaled / r.d;
  const rem = scaled % r.d;
  if (rem * 2n >= r.d) q += 1n;
  const digits = q.toString().padStart(11, '0');
  return `${neg ? '-' : ''}${digits.slice(0, -10)}.${digits.slice(-10)}`;
}
