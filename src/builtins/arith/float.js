// L038-arith: OPA's non-integer arithmetic is math/big.Float with a 64-bit mantissa
// (topdown/arithmetic.go): operands are rounded to that precision, the operation is
// rounded again to nearest-even, and the result prints as the shortest decimal that
// rounds back to it, in Go's 'g' style (exponent form outside [1e-4, 1e6)).
// A binary float here is {sign, m, e}: sign * m * 2^e, m a 64-bit integer or 0.

import { decimalOf, isInteger } from '../../core/number.js';

const MIN_M = 1n << 63n;
const MAX_M = 1n << 64n;
const bitLen = (n) => n.toString(2).length;
const pow10 = (k) => 10n ** BigInt(k);

/** The exact bigint of an integer number, or null when it is not one or is enormous. */
export function integerOf(n) {
  if (!isInteger(n)) return null;
  const d = decimalOf(n);
  if (d.sign === 0) return 0n;
  if (d.exp > 2000000n) return null;
  const exp = Number(d.exp);
  return BigInt(d.sign) * BigInt(d.digits + '0'.repeat(exp - d.digits.length));
}

// num/den * 2^shift as [quotient, remainder, denominator] of the scaled division.
function scaledDivmod(num, den, shift) {
  const top = shift >= 0 ? num << BigInt(shift) : num;
  const bottom = shift >= 0 ? den : den << BigInt(-shift);
  return [top / bottom, top % bottom, bottom];
}

/** sign * num/den * 2^expOffset rounded to a 64-bit mantissa, nearest-even. */
function roundValue(sign, num, den, expOffset) {
  if (num === 0n) return { sign, m: 0n, e: 0 };
  let e = bitLen(num) - bitLen(den) + expOffset - 63;
  for (;;) {
    const [q, r, bottom] = scaledDivmod(num, den, expOffset - e);
    if (q < MIN_M) { e -= 1; continue; }
    if (q >= MAX_M) { e += 1; continue; }
    let m = q;
    const twice = r * 2n;
    if (twice > bottom || (twice === bottom && q % 2n === 1n)) m += 1n;
    if (m >= MAX_M) { m >>= 1n; e += 1; }
    return { sign, m, e };
  }
}

// A number whose decimal exponent is past exact construction: keep its leading
// digits and scale them by the matching power of two (text stays right for the
// plain powers of ten such numbers usually are).
function hugeOf(sign, digits, exp) {
  const head = digits.slice(0, 19);
  const t = (exp - 1) * Math.log2(10);
  const whole = Math.floor(t);
  const scaled = BigInt(Math.round(Math.pow(2, t - whole) * 1e18));
  const num = BigInt(head) * scaled;
  const den = pow10(head.length - 1) * 1000000000000000000n;
  return roundValue(sign, num, den, whole);
}

/** A RegoNumber rounded to a 64-bit-mantissa binary float, as OPA reads it. */
export function floatOf(n) {
  const d = decimalOf(n);
  if (d.sign === 0) return { sign: n.text.startsWith('-') ? -1 : 1, m: 0n, e: 0 };
  if (d.exp > 200000n || d.exp < -200000n) return hugeOf(d.sign, d.digits, Number(d.exp));
  const k = Number(d.exp) - d.digits.length;
  const digits = BigInt(d.digits);
  if (k >= 0) return roundValue(d.sign, digits * pow10(k), 1n, 0);
  return roundValue(d.sign, digits, pow10(-k), 0);
}

export function floatAdd(a, b) {
  if (a.m === 0n && b.m === 0n) return { sign: a.sign === b.sign ? a.sign : 1, m: 0n, e: 0 };
  if (a.m === 0n) return b;
  if (b.m === 0n) return a;
  const e = Math.min(a.e, b.e);
  if (Math.abs(a.e - b.e) > 10000) return a.e > b.e ? a : b;
  const sum = BigInt(a.sign) * (a.m << BigInt(a.e - e)) + BigInt(b.sign) * (b.m << BigInt(b.e - e));
  if (sum === 0n) return { sign: 1, m: 0n, e: 0 };
  return roundValue(sum < 0n ? -1 : 1, sum < 0n ? -sum : sum, 1n, e);
}

export function floatMul(a, b) {
  return roundValue(a.sign * b.sign, a.m * b.m, 1n, a.e + b.e);
}

export function floatDiv(a, b) {
  return roundValue(a.sign * b.sign, a.m, b.m, a.e - b.e);
}

// Compare coeff * 2^exp2 with digits * 10^k: -1, 0 or 1.
function cmpBinaryDecimal(coeff, exp2, digits, k) {
  let left = coeff;
  let right = digits;
  if (exp2 >= 0) left <<= BigInt(exp2); else right <<= BigInt(-exp2);
  if (k >= 0) right *= pow10(k); else left *= pow10(-k);
  return left === right ? 0 : left < right ? -1 : 1;
}

// floor/ceil of coeff * 2^exp2 / 10^k, and whether the division is exact.
function ratioBound(coeff, exp2, k, ceil) {
  let top = coeff;
  let bottom = 1n;
  if (exp2 >= 0) top <<= BigInt(exp2); else bottom <<= BigInt(-exp2);
  if (k >= 0) bottom *= pow10(k); else top *= pow10(-k);
  const q = top / bottom;
  const exact = top % bottom === 0n;
  return [ceil && !exact ? q + 1n : q, exact];
}

// The digit range [lo, hi] of nd-digit decimals (times 10^k) inside the rounding
// interval of f, whose ends are included exactly when f's mantissa is even.
function digitRange(f, k) {
  const even = f.m % 2n === 0n;
  const lowCoeff = f.m === MIN_M ? 4n * f.m - 1n : 2n * f.m - 1n;
  const lowExp = f.m === MIN_M ? f.e - 2 : f.e - 1;
  let [lo, loExact] = ratioBound(lowCoeff, lowExp, k, true);
  if (loExact && !even) lo += 1n;
  let [hi, hiExact] = ratioBound(2n * f.m + 1n, f.e - 1, k, false);
  if (hiExact && !even) hi -= 1n;
  return [lo, hi];
}

// Which of two candidate digits is nearer f (times 10^k); a tie goes to the even.
function nearer(f, k, a, b) {
  if (a === b) return a;
  const [small, big] = a < b ? [a, b] : [b, a];
  const cmp = cmpBinaryDecimal(2n * f.m, f.e, small + big, k);
  if (cmp < 0) return small;
  if (cmp > 0) return big;
  return small % 2n === 0n ? small : big;
}

function shortestDigits(f) {
  let dp = Math.floor((f.e + 64) * Math.log10(2)) + 1;
  while (cmpBinaryDecimal(f.m, f.e, 1n, dp) >= 0) dp += 1;
  while (cmpBinaryDecimal(f.m, f.e, 1n, dp - 1) < 0) dp -= 1;
  for (let nd = 1; nd <= 21; nd += 1) {
    const k = dp - nd;
    const [lo, hi] = digitRange(f, k);
    const first = pow10(nd - 1);
    const last = pow10(nd);
    const from = lo < first ? first : lo;
    const to = hi > last ? last : hi;
    if (from > to) continue;
    let [best] = ratioBound(f.m, f.e, k, false);
    if (best < from) best = from;
    if (best > to) best = to;
    for (const cand of [best - 1n, best + 1n]) {
      if (cand >= from && cand <= to) best = nearer(f, k, best, cand);
    }
    const text = best.toString();
    return [text, dp + text.length - nd];
  }
  return [f.m.toString(), dp];
}

/** Go 'g' style for a digit string whose point sits after dp digits. */
export function formatDigits(sign, rawDigits, rawDp) {
  let digits = rawDigits.replace(/0+$/, '');
  if (digits === '') digits = '0';
  const dp = rawDp;
  const head = sign < 0 ? '-' : '';
  const exp = dp - 1;
  if (exp < -4 || exp >= 6) {
    const frac = digits.length > 1 ? `.${digits.slice(1)}` : '';
    const e = `${exp < 0 ? '-' : '+'}${String(Math.abs(exp)).padStart(2, '0')}`;
    return `${head}${digits[0]}${frac}e${e}`;
  }
  if (dp <= 0) return `${head}0.${'0'.repeat(-dp)}${digits}`;
  if (dp >= digits.length) return head + digits + '0'.repeat(dp - digits.length);
  return `${head}${digits.slice(0, dp)}.${digits.slice(dp)}`;
}

/** The text OPA prints a computed binary float as. */
export function floatText(f) {
  if (f.m === 0n) return f.sign < 0 ? '-0' : '0';
  if (Math.abs(f.e) > 700000) {
    const dp = Math.round((f.e + 63) * Math.log10(2)) + 1;
    return formatDigits(f.sign, '1', dp);
  }
  const [digits, dp] = shortestDigits(f);
  return formatDigits(f.sign, digits, dp);
}

/** Go strconv.FormatFloat(x, 'g', -1, 64): JS gives the same shortest digits. */
export function doubleText(x) {
  if (x === 0) return Object.is(x, -0) ? '-0' : '0';
  const m = /^(-?)([0-9]+)(?:\.([0-9]+))?(?:e([+-][0-9]+))?$/.exec(String(x));
  const all = m[2] + (m[3] ?? '');
  const lead = all.length - all.replace(/^0+/, '').length;
  const digits = all.slice(lead);
  const dp = m[2].length - lead + Number(m[4] ?? 0);
  return formatDigits(m[1] === '-' ? -1 : 1, digits, dp);
}
