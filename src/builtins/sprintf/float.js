// L061-sprintf: Go's float formatting (strconv.FormatFloat as fmt calls it) over a binary64.
// A finite double is mantissa * 2^exp exactly, so its exact decimal expansion is a BigInt
// computation: for exp < 0, mantissa * 5^-exp scaled by 10^exp. Every rounding below is
// round-half-even on those exact digits, which is strconv's rule. The shortest form (the
// default precision of %g and %v) takes its digits from the host's shortest round-trip
// rendering and re-lays them out by Go's rules; the digits themselves are the unique
// shortest set that reads back as the same double, in Go and here alike.
//
// A decimal is {digits, dp}: the value is int(digits) * 10^(dp - digits.length), digits
// with no leading zero (the zero value is digits "0", dp 1). Sign is the caller's.

const view = new DataView(new ArrayBuffer(8));

/** The parts of a finite double: sign, mantissa (bigint), and exponent with value = mantissa * 2^exp. */
export function partsOf(f) {
  view.setFloat64(0, f);
  const bits = view.getBigUint64(0);
  const sign = (bits >> 63n) === 1n ? -1 : 1;
  const biased = Number((bits >> 52n) & 0x7ffn);
  const frac = bits & ((1n << 52n) - 1n);
  if (biased === 0) return { sign, mantissa: frac, exp: -1074 };
  return { sign, mantissa: frac | (1n << 52n), exp: biased - 1075 };
}

/** The exact decimal expansion of |f| (f finite, nonzero). */
function exactDecimal(f) {
  const { mantissa, exp } = partsOf(f);
  if (exp >= 0) {
    const digits = (mantissa << BigInt(exp)).toString();
    return { digits, dp: digits.length };
  }
  const scaled = (mantissa * 5n ** BigInt(-exp)).toString();
  return { digits: scaled, dp: scaled.length + exp };
}

/** The shortest round-trip digits of |f| (f finite, nonzero), as a decimal. */
function shortestDecimal(f) {
  const text = String(Math.abs(f));
  const [mant, expText] = text.split('e');
  const exp = expText === undefined ? 0 : Number(expText);
  const dot = mant.indexOf('.');
  const whole = dot < 0 ? mant : mant.slice(0, dot);
  const frac = dot < 0 ? '' : mant.slice(dot + 1);
  let digits = whole + frac;
  let dp = whole.length + exp;
  while (digits.startsWith('0')) {
    digits = digits.slice(1);
    dp -= 1;
  }
  digits = digits.replace(/0+$/, '') || '0';
  return { digits, dp };
}

// Round a decimal to `keep` significant digits, half-even on the exact tail. keep >= 1.
// Returns the rounded decimal (digits may end in zeros; the caller trims or keeps them).
function roundSig(dec, keep) {
  const { digits, dp } = dec;
  if (digits.length <= keep) return dec;
  const head = digits.slice(0, keep);
  const tail = digits.slice(keep);
  const half = `5${'0'.repeat(tail.length - 1)}`;
  let up = tail > half;
  if (tail === half) up = head.charCodeAt(keep - 1) % 2 === 1;
  if (!up) return { digits: head, dp };
  const bumped = (BigInt(head) + 1n).toString();
  if (bumped.length > keep) return { digits: bumped.slice(0, keep), dp: dp + 1 };
  return { digits: bumped, dp };
}

const trimZeros = (digits) => digits.replace(/0+$/, '') || '0';

// Lay digits out in %f form with exactly `prec` digits after the point (digits already
// rounded so nothing sits past the last kept place); sharp keeps the point at prec 0.
function layFixed(dec, prec, sharp) {
  const { digits, dp } = dec;
  let whole;
  let frac;
  if (dp <= 0) {
    whole = '0';
    frac = '0'.repeat(-dp) + digits;
  } else if (dp >= digits.length) {
    whole = digits + '0'.repeat(dp - digits.length);
    frac = '';
  } else {
    whole = digits.slice(0, dp);
    frac = digits.slice(dp);
  }
  frac = frac.padEnd(prec, '0').slice(0, prec);
  if (prec === 0) return sharp ? `${whole}.` : whole;
  return `${whole}.${frac}`;
}

// Lay digits out in %e form: one digit, point, `prec` digits, then e±NN (at least two).
function layExp(dec, prec, sharp, upper) {
  const digits = dec.digits.padEnd(prec + 1, '0');
  const mant = prec === 0 ? digits[0] + (sharp ? '.' : '') : `${digits[0]}.${digits.slice(1, prec + 1)}`;
  const e = dec.dp - 1;
  const sign = e < 0 ? '-' : '+';
  const num = String(Math.abs(e)).padStart(2, '0');
  return `${mant}${upper ? 'E' : 'e'}${sign}${num}`;
}

function formatFixed(f, prec, sharp) {
  if (f === 0) return layFixed({ digits: '0', dp: 1 }, prec, sharp);
  const dec = exactDecimal(f);
  // Keep every digit down to the last fractional place: dp + prec significant digits.
  const keep = dec.dp + prec;
  if (keep < 0) return layFixed({ digits: '0', dp: 1 }, prec, sharp);
  if (keep === 0) {
    // The value is 0.digits of the last place: past the half rounds up, exactly on it
    // rounds to zero (the even neighbour).
    const up = dec.digits > '5'.padEnd(dec.digits.length, '0');
    return layFixed(up ? { digits: '1', dp: 1 - prec } : { digits: '0', dp: 1 }, prec, sharp);
  }
  return layFixed(roundSig(dec, keep), prec, sharp);
}

function formatExp(f, prec, sharp, upper) {
  if (f === 0) return layExp({ digits: '0', dp: 1 }, prec, sharp, upper);
  return layExp(roundSig(exactDecimal(f), prec + 1), prec, sharp, upper);
}

// %g: prec significant digits (0 reads as 1), trailing zeros trimmed unless sharp.
// The exponent form is chosen when exp < -4 or exp >= prec, exp = dp - 1 after rounding.
function formatGeneral(f, prec, sharp, upper) {
  if (f === 0) {
    if (!sharp) return '0';
    const p = prec === undefined ? 6 : Math.max(prec, 1);
    return p === 1 ? '0.' : `0.${'0'.repeat(p - 1)}`;
  }
  // No precision: the shortest digits, with the exponent threshold of a precision of 6
  // (strconv's 'g' at prec -1); sharp instead fixes the precision at 6 significant digits.
  const p = prec === undefined ? 6 : Math.max(prec, 1);
  const sig = prec === undefined ? shortestDecimal(f) : roundSig(exactDecimal(f), p);
  const exp = sig.dp - 1;
  const digits = sharp ? sig.digits.padEnd(Math.max(p, sig.digits.length), '0') : trimZeros(sig.digits);
  const dec = { digits, dp: sig.dp };
  if (exp < -4 || exp >= p) {
    return layExp(dec, sharp ? digits.length - 1 : Math.max(digits.length - 1, 0), sharp, upper);
  }
  const frac = Math.max(digits.length - sig.dp, 0);
  return layFixed(dec, frac, sharp);
}


// Round the 53-bit significand to `keep` hex fraction digits, half-even; a carry out of
// the top renormalizes 1.xxx and answers carry 1 for the exponent.
function roundHex(scaled, keep) {
  const drop = BigInt((13 - keep) * 4);
  const tail = scaled & ((1n << drop) - 1n);
  const half = 1n << (drop - 1n);
  let head = scaled >> drop;
  if (tail > half || (tail === half && (head & 1n) === 1n)) head += 1n;
  let carry = 0;
  if (head >> BigInt(keep * 4 + 1) !== 0n) {
    head >>= 1n;
    carry = 1;
  }
  return { scaled: head << drop, carry };
}


// The 13 hex fraction digits of a scaled significand, laid out for the precision: exact
// with zeros trimmed by default (%#x pads back to four, %#X does not), cut or padded to
// a stated precision.
function hexFrac(scaled, hex, prec, sharp, upper) {
  let digits = '';
  for (let i = 0; i < 13; i += 1) {
    digits += hex[Number((scaled >> BigInt(48 - i * 4)) & 0xfn)];
  }
  if (prec !== undefined) return digits.slice(0, prec).padEnd(prec, '0');
  digits = digits.replace(/0+$/, '');
  return sharp && !upper ? digits.padEnd(4, '0') : digits;
}

// %x on a float: 0x1.ffp+07. The mantissa is the 53-bit significand in hex; a precision
// rounds it half-even to that many hex digits, the default is exact with zeros trimmed.
function formatHexFloat(f, prec, sharp, upper) {
  const { mantissa, exp } = partsOf(f);
  const hex = upper ? '0123456789ABCDEF' : '0123456789abcdef';
  if (mantissa === 0n) {
    const frac = prec === undefined ? (sharp ? (upper ? '.' : '.0000') : '') : prec === 0 ? (sharp ? '.' : '') : `.${'0'.repeat(prec)}`;
    return `0${upper ? 'X' : 'x'}0${frac}${upper ? 'P' : 'p'}+00`;
  }
  // Normalize to 1.xxx * 2^e: the significand's top bit is the units digit.
  const top = mantissa.toString(2).length - 1;
  let e = exp + top;
  let scaled = mantissa << BigInt(52 - top); // 53 bits: 1 followed by 52 fraction bits
  const keep = prec === undefined ? 13 : prec;
  if (keep < 13) {
    const rounded = roundHex(scaled, keep);
    scaled = rounded.scaled;
    e += rounded.carry;
  }
  const fracDigits = hexFrac(scaled, hex, prec, sharp, upper);
  const point = fracDigits === '' ? (sharp ? '.' : '') : '.';
  const sign = e < 0 ? '-' : '+';
  const num = String(Math.abs(e)).padStart(2, '0');
  return `0${upper ? 'X' : 'x'}1${point}${fracDigits}${upper ? 'P' : 'p'}${sign}${num}`;
}

/**
 * The unsigned body of a float verb (f F e E g G x X, and v as g), or null when the verb
 * is not a float verb. prec is undefined for the default. Zero is unsigned here; the
 * caller adds the sign (a -0 keeps its minus there).
 */
export function floatBody(f, verb, prec, sharp) {
  const upper = verb === verb.toUpperCase();
  switch (verb.toLowerCase()) {
    case 'f': return formatFixed(f, prec === undefined ? 6 : prec, sharp);
    case 'e': return formatExp(f, prec === undefined ? 6 : prec, sharp, upper);
    case 'g':
    case 'v': return formatGeneral(f, prec, sharp, upper);
    case 'x': return formatHexFloat(f, prec, sharp, upper);
    case 'b': {
      const { mantissa, exp } = partsOf(f);
      return `${mantissa}p${exp < 0 ? '-' : '+'}${Math.abs(exp)}`;
    }
    default: return null;
  }
}
