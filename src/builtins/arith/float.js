// The floating form of a Rego number, as OPA holds one: Go's big.Float parsed from the number's text at the precision
// a zero big.Float takes (64 mantissa bits), each operation rounded to nearest with ties to even, and the result's text
// as Go's Float.Text writes it (topdown/builtins FloatToNumber: 'f' for a whole value, else 'g' at its shortest
// length).
//
// A value is {neg, m, e} with value = (-1)^neg x m x 2^e. m is zero, or exactly 64 bits (2^63 <= m < 2^64), so one
// ulp of a non-zero value is 2^e.

const ONE = 1n;
const TWO_63 = ONE << 63n;
const TWO_64 = ONE << 64n;
const PRECISION = 64;
const LOG10_2 = 0.30102999566398114;

/** The number zero, with the given sign bit. */
export function zero(neg = false) {
  return { neg, m: 0n, e: 0 };
}

/** Whether `f` is zero. */
export function isZero(f) {
  return f.m === 0n;
}

/** `f` with its sign bit flipped. */
export function negate(f) {
  return { neg: !f.neg, m: f.m, e: f.e };
}

function bitLength(x) {
  return x === 0n ? 0 : x.toString(2).length;
}

const pow10 = (n) => 10n ** BigInt(n);
const pow2 = (n) => ONE << BigInt(n);

// round-half-even of n / d, for n >= 0 and d > 0.
function roundQuotient(n, d) {
  let q = n / d;
  const r = n - q * d;
  const twice = r * 2n;
  if (twice > d || (twice === d && (q & ONE) === ONE)) q += ONE;
  return q;
}

// n x 2^shift / d, rounded to a whole number, for n >= 0 and d > 0.
function scaleRound(n, d, shift) {
  return shift >= 0 ? roundQuotient(n << BigInt(shift), d) : roundQuotient(n, d << BigInt(-shift));
}

// The 64-bit mantissa of `m` x 2^e, rounded to nearest with ties to even.
function rounded(m, e) {
  const bits = bitLength(m);
  if (bits <= PRECISION) return { m: m << BigInt(PRECISION - bits), e: e - (PRECISION - bits) };
  const shift = bits - PRECISION;
  let mant = roundQuotient(m, pow2(shift));
  let exp = e + shift;
  if (mant === TWO_64) {
    mant = TWO_63;
    exp += 1;
  }
  return { m: mant, e: exp };
}

// The 64-bit mantissa of num / den, with the power of two it is scaled by.
function quotient(num, den) {
  let shift = PRECISION + bitLength(den) - bitLength(num);
  let m = scaleRound(num, den, shift);
  while (bitLength(m) > PRECISION) {
    shift -= 1;
    m = scaleRound(num, den, shift);
  }
  while (bitLength(m) < PRECISION) {
    shift += 1;
    m = scaleRound(num, den, shift);
  }
  return { m, shift };
}

/** The nearest 64-bit float to the decimal text `text` (Go's big.Float.SetString). */
export function fromText(text) {
  const neg = text.startsWith('-');
  const body = neg ? text.slice(1) : text;
  const parts = /^([0-9]+)(?:\.([0-9]+))?(?:[eE]([+-]?[0-9]+))?$/.exec(body);
  const frac = parts[2] ?? '';
  const digits = `${parts[1]}${frac}`.replace(/^0+/, '');
  if (digits === '') return zero(neg);
  const exp10 = Number(parts[3] ?? '0') - frac.length;
  const mant = BigInt(digits);
  const num = exp10 >= 0 ? mant * 5n ** BigInt(exp10) : mant;
  const den = exp10 >= 0 ? ONE : 5n ** BigInt(-exp10);
  const q = quotient(num, den);
  return { neg, m: q.m, e: exp10 - q.shift };
}

// a's magnitude in units of 2^e, signed, for e at or below a.e.
function magnitudeAt(a, e) {
  const mag = a.m << BigInt(a.e - e);
  return a.neg ? -mag : mag;
}

/** The sum of `a` and `b`. */
export function add(a, b) {
  if (a.m === 0n && b.m === 0n) return zero(a.neg && b.neg);
  if (a.m === 0n) return { neg: b.neg, m: b.m, e: b.e };
  if (b.m === 0n) return { neg: a.neg, m: a.m, e: a.e };
  const e = Math.min(a.e, b.e);
  const sum = magnitudeAt(a, e) + magnitudeAt(b, e);
  if (sum === 0n) return zero(false);
  const neg = sum < 0n;
  const r = rounded(neg ? -sum : sum, e);
  return { neg, m: r.m, e: r.e };
}

/** `a` minus `b`. */
export function subtract(a, b) {
  return add(a, negate(b));
}

/** The product of `a` and `b`. */
export function multiply(a, b) {
  const neg = a.neg !== b.neg;
  if (a.m === 0n || b.m === 0n) return zero(neg);
  const r = rounded(a.m * b.m, a.e + b.e);
  return { neg, m: r.m, e: r.e };
}

/** `a` divided by `b`, for `b` not zero. */
export function divide(a, b) {
  const neg = a.neg !== b.neg;
  if (a.m === 0n) return zero(neg);
  const q = quotient(a.m, b.m);
  return { neg, m: q.m, e: a.e - b.e - q.shift };
}

/** Whether `f`'s value is a whole number. */
export function isInteger(f) {
  if (f.m === 0n || f.e >= 0) return true;
  const bits = -f.e;
  if (bits > PRECISION) return false;
  return (f.m & (pow2(bits) - ONE)) === 0n;
}

/** `f`'s value as a bigint, for a whole `f`. */
export function integerOf(f) {
  if (f.m === 0n) return 0n;
  const mag = f.e >= 0 ? f.m << BigInt(f.e) : f.m >> BigInt(-f.e);
  return f.neg ? -mag : mag;
}

// The exact value of `f` as a fraction: {num, den}, both positive.
function fractionOf(f) {
  return f.e >= 0 ? { num: f.m << BigInt(f.e), den: ONE } : { num: f.m, den: pow2(-f.e) };
}

// -1, 0 or 1 as d x 10^place is below, equal to or above b x 2^power, exactly.
function comparePlaces(d, place, b, power) {
  const left = { num: place >= 0 ? d * pow10(place) : d, den: place >= 0 ? ONE : pow10(-place) };
  const right = { num: power >= 0 ? b * pow2(power) : b, den: power >= 0 ? ONE : pow2(-power) };
  const x = left.num * right.den;
  const y = right.num * left.den;
  if (x === y) return 0;
  return x < y ? -1 : 1;
}

// Whether the positive fraction `fr` is at or above 10^place.
function atLeast(fr, place) {
  return place >= 0 ? fr.num >= fr.den * pow10(place) : fr.num * pow10(-place) >= fr.den;
}

// The largest k with 10^k <= fr.
function decimalExponent(fr) {
  let k = Math.floor((bitLength(fr.num) - bitLength(fr.den)) * LOG10_2) - 1;
  while (atLeast(fr, k + 1)) k += 1;
  while (!atLeast(fr, k)) k -= 1;
  return k;
}

// The nearest whole number to fr x 10^-place.
function digitsAt(fr, place) {
  return place <= 0 ? roundQuotient(fr.num * pow10(-place), fr.den) : roundQuotient(fr.num, fr.den * pow10(place));
}

// The shortest digits of the positive value `f`: {digits, exp} with value = 0.digits x 10^exp.
export function shortestDigits(f) {
  const fr = fractionOf(f);
  const half = f.e - 1;
  const low = 2n * f.m - ONE;
  const high = 2n * f.m + ONE;
  const inclusive = (f.m & 2n) === 0n;
  const top = decimalExponent(fr);
  for (let k = 1; k <= 40; k += 1) {
    const found = digitsOfLength(fr, k, top, { low, high, half, inclusive });
    if (found !== null) return found;
  }
  return null;
}

// The k-digit form of `fr` when it lies within half an ulp of the value.
function digitsOfLength(fr, k, top, interval) {
  for (const place of [top - k + 1, top - k + 2]) {
    const found = digitsOfPlace(fr, k, place, interval);
    if (found !== null) return found;
  }
  return null;
}

// The k-digit form of `fr` at `place`, when it lies within half an ulp of the value.
function digitsOfPlace(fr, k, place, interval) {
  const nearest = digitsAt(fr, place);
  for (const d of [nearest, nearest - ONE, nearest + ONE]) {
    const digits = d.toString();
    if (digits.length !== k || !insideInterval(d, place, interval)) continue;
    return trimZeros(digits, place);
  }
  return null;
}

// Whether d x 10^place lies within half an ulp of the value.
function insideInterval(d, place, { low, high, half, inclusive }) {
  const below = comparePlaces(d, place, low, half);
  if (below < 0 || (below === 0 && !inclusive)) return false;
  return comparePlaces(d, place, high, half) <= 0;
}

// The same value's digits and decimal exponent, without trailing zeros.
function trimZeros(digits, place) {
  let text = digits;
  let at = place;
  while (text.length > 1 && text.endsWith('0')) {
    text = text.slice(0, -1);
    at += 1;
  }
  return { digits: text, exp: at + text.length };
}

/** The text of `f`: Go's Float.Text('f', -1) for a whole value, else Float.Text('g', -1). */
export function textOf(f) {
  if (f.m === 0n) return f.neg ? '-0' : '0';
  const sign = f.neg ? '-' : '';
  const found = shortestDigits(f);
  return sign + (isInteger(f) ? wholeText(found) : placeText(found));
}

// Go's fmtF for a whole value's shortest digits: 0.digits x 10^exp, with no fraction.
function wholeText({ digits, exp }) {
  return exp >= digits.length ? `${digits}${'0'.repeat(exp - digits.length)}` : digits;
}

// Go's fmtE and fmtF for the shortest digits of a value that is 0.digits x 10^exp.
function placeText({ digits, exp }) {
  const index = exp - 1;
  if (index < -4 || index >= 6) {
    const rest = digits.length > 1 ? `.${digits.slice(1)}` : '';
    const power = String(Math.abs(index)).padStart(2, '0');
    return `${digits[0]}${rest}e${index < 0 ? '-' : '+'}${power}`;
  }
  if (exp <= 0) return `0.${'0'.repeat(-exp)}${digits}`;
  if (exp >= digits.length) return `${digits}${'0'.repeat(exp - digits.length)}`;
  return `${digits.slice(0, exp)}.${digits.slice(exp)}`;
}
