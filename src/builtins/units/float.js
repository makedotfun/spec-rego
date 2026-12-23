// L080-units: the amount text as a decimal, and Go's big.Float reading of it.
//
// Both builtins read the amount with Go's math/big (big.Rat for units.parse, big.Float
// for units.parse_bytes and for ast.NumberInRange's magnitude bound). The decimal
// grammar is the one those share for the texts extractNumAndUnit can hand over: an
// optional sign, digits with an optional point (".5" and "5." pass, "." does not), and
// an optional exponent.
//
// big.Float's SetString at 64 bits of precision is not always the correctly rounded
// value: it splits the amount into an exact integer mantissa times 2^exp5 times
// 5^exp5, where exp5 is the written exponent less the count of fraction digits, and
// when |exp5| > 27 the power of five is itself rounded -- computed at 128 bits of
// precision by binary exponentiation with a 192-bit factor (floatconv.go's pow5) --
// before the multiply or divide that rounds to 64 bits. An amount exactly halfway
// between two 64-bit values, spelled with enough fraction digits, therefore rounds
// the way that approximation falls, not to even. round64 reproduces that path; with
// |exp5| <= 27 the power of five is exact and so is the rounding.

const DECIMAL_RE = /^([+-]?)(?:([0-9]+)(?:\.([0-9]*))?|\.([0-9]+))(?:[eE]([+-]?[0-9]+))?$/;

/**
 * The amount text as a decimal, or null when it is not a number. `digits` and `exp10`
 * give the exact value sign * digits * 10^exp10 with digits free of leading and
 * trailing zeros ('' for zero); `rawDigits` is the mantissa's digits as written, for
 * big.Float's path, and `exp5` the written exponent less the fraction digit count.
 */
export function parseDecimal(text) {
  const m = DECIMAL_RE.exec(text);
  if (m === null) return null;
  const frac = m[3] ?? m[4] ?? '';
  const rawDigits = ((m[2] ?? '') + frac).replace(/^0+/, '');
  const exponent = m[5] === undefined ? 0 : Number(m[5]);
  if (rawDigits === '') return { sign: 1, digits: '', exp10: 0, rawDigits: '', exp5: 0 };
  const digits = rawDigits.replace(/0+$/, '');
  const exp10 = exponent - frac.length + (rawDigits.length - digits.length);
  return {
    sign: m[1] === '-' ? -1 : 1,
    digits,
    exp10,
    rawDigits,
    exp5: exponent - frac.length,
  };
}

// numer / denom * 2^shift2 rounded to a 64-bit significand, to nearest with ties to
// even: {q, e} with the value q * 2^(e-63) and q in [2^63, 2^64). numer and denom
// are positive bigints.
function roundRational64(numer, denom, shift2) {
  const compare = (k) => {
    const d = k - shift2;
    const left = d >= 0 ? numer : numer << BigInt(-d);
    const right = d >= 0 ? denom << BigInt(d) : denom;
    if (left === right) return 0;
    return left < right ? -1 : 1;
  };
  let e = numer.toString(2).length - denom.toString(2).length + shift2;
  while (compare(e) < 0) e -= 1;
  while (compare(e + 1) >= 0) e += 1;
  const scale = shift2 - e + 63;
  const scaledNumer = scale >= 0 ? numer << BigInt(scale) : numer;
  const scaledDenom = scale >= 0 ? denom : denom << BigInt(-scale);
  let q = scaledNumer / scaledDenom;
  const twiceRemainder = (scaledNumer % scaledDenom) * 2n;
  if (twiceRemainder > scaledDenom || (twiceRemainder === scaledDenom && (q & 1n) === 1n)) {
    q += 1n;
  }
  if (q === 1n << 64n) {
    q >>= 1n;
    e += 1;
  }
  return { q, e };
}

// A big.Float of `prec` bits as {q, e, prec} with value q * 2^(e-(prec-1)).
function floatFromUint(x, prec) {
  const bits = x.toString(2).length;
  return { q: x << BigInt(prec - bits), e: bits - 1, prec };
}

// The product of two such floats rounded to `prec` bits, to nearest with ties to
// even, as big.Float's Mul does.
function mulFloat(a, b, prec) {
  const product = a.q * b.q;
  const shift = product.toString(2).length - prec;
  let kept;
  if (shift > 0) {
    kept = product >> BigInt(shift);
    const remainder = product - (kept << BigInt(shift));
    const half = 1n << BigInt(shift - 1);
    if (remainder > half || (remainder === half && (kept & 1n) === 1n)) kept += 1n;
  } else {
    kept = product << BigInt(-shift);
  }
  let e = a.e + b.e + shift - a.prec - b.prec + prec + 1;
  if (kept === 1n << BigInt(prec)) {
    kept >>= 1n;
    e += 1;
  }
  return { q: kept, e, prec };
}

// 5^n at 128 bits of precision, by floatconv.go's pow5: exact through 5^27, then
// binary exponentiation from there with a 192-bit factor.
function pow5(n) {
  if (n <= 27) return floatFromUint(5n ** BigInt(n), 128);
  let z = floatFromUint(5n ** 27n, 128);
  let f = floatFromUint(5n, 192);
  let rest = n - 27;
  while (rest > 0) {
    if (rest % 2 === 1) z = mulFloat(z, f, 128);
    f = mulFloat(f, f, 192);
    rest = Math.floor(rest / 2);
  }
  return z;
}

/**
 * A non-zero decimal read as Go's big.Float of 64 bits of precision (SetString):
 * {q, e} with the value q * 2^(e-63) and q in [2^63, 2^64), the sign apart.
 */
export function round64(decimal) {
  if (decimal.exp5 >= -27 && decimal.exp5 <= 27) {
    let numer = BigInt(decimal.digits);
    let denom = 1n;
    if (decimal.exp10 >= 0) numer *= 10n ** BigInt(decimal.exp10);
    else denom *= 10n ** BigInt(-decimal.exp10);
    return roundRational64(numer, denom, 0);
  }
  const p = pow5(Math.abs(decimal.exp5));
  const mantissa = BigInt(decimal.rawDigits);
  if (decimal.exp5 > 0) {
    return roundRational64(mantissa * p.q, 1n, decimal.exp5 + p.e - 127);
  }
  return roundRational64(mantissa, p.q, decimal.exp5 - p.e + 127);
}

/**
 * ast.NumberInRange of the amount text: an invalid number and zero are in range; any
 * other amount's 64-bit big.Float MantExp exponent must lie in [-100000, 100000].
 */
export function numberInRange(text) {
  const decimal = parseDecimal(text);
  if (decimal === null || decimal.digits === '') return true;
  const order = decimal.exp10 + decimal.digits.length;
  if (order > 30120 || order < -30120) return false;
  const mantExp = round64(decimal).e + 1;
  return mantExp <= 100000 && mantExp >= -100000;
}
