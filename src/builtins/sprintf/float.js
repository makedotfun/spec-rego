// L061-sprintf float verbs: %e %E %f %F %g %G and the %x/%X hexadecimal float, over the 64-bit big.Float a
// number reads as (values.js). Rounding is to nearest, ties to even, on that binary value's exact decimal
// expansion, as Go's math/big formats it. %g without a precision prints the shortest digits that read back as
// the same float, in exponent form when the exponent is below -4 or at least 6; with a precision it keeps that
// many significant digits, in exponent form below -4 or at the precision. No Rego number is an infinity or a
// NaN, so those words never print; a negative zero keeps its sign.

import { decimalOf } from '../../core/number.js';
import { parseFloat } from '../arith/bigfloat.js';
import { padNumeric } from './pad.js';
import { floatOf } from './values.js';

const MAX_PREC = 200000;

// The exact decimal of a big.Float {neg, m, e}: {digits, dp} with value 0.digits x 10^dp, digits without a
// leading zero and '0' for zero. Past a large binary exponent the expansion is not built; the number's own
// decimal digits stand in, which agree to every digit a shortest or modest-precision form can show.
function decimalDigits(bf, text) {
  if (bf.m === 0n) return { digits: '0', dp: 1 };
  if (bf.e > 30000 || bf.e < -30000) {
    const d = decimalOf({ text });
    return d.sign === 0 ? { digits: '0', dp: 1 } : { digits: d.digits, dp: Number(d.exp) };
  }
  let digits;
  let dp;
  if (bf.e >= 0) {
    digits = (bf.m << BigInt(bf.e)).toString();
    dp = digits.length;
  } else {
    digits = (bf.m * 5n ** BigInt(-bf.e)).toString();
    dp = digits.length + bf.e;
  }
  return { digits: digits.replace(/0+$/, '') || '0', dp };
}

const digitAt = (digits, i) => (i >= 0 && i < digits.length ? digits.charCodeAt(i) - 48 : 0);

// `digits` rounded to `n` significant digits, ties to even, as {digits, carry}: carry says the rounding ran
// past the front (999 to 1000), so the decimal point moves one place. n below 1 rounds to zero or to one unit
// of the place n names, for %f of a small value.
function roundSig(digits, n) {
  if (n >= digits.length) return { digits, carry: false };
  if (n < 0) return { digits: '0', carry: false };
  if (n === 0) {
    const up = digits[0] > '5' || (digits[0] === '5' && /[1-9]/.test(digits.slice(1)));
    return up ? { digits: '1', carry: true } : { digits: '0', carry: false };
  }
  const rest = digits.slice(n);
  const up = rest[0] > '5' || (rest[0] === '5' && (/[1-9]/.test(rest.slice(1)) || digitAt(digits, n - 1) % 2 === 1));
  if (!up) return { digits: digits.slice(0, n), carry: false };
  const kept = digits.slice(0, n).split('');
  let i = n - 1;
  while (i >= 0 && kept[i] === '9') {
    kept[i] = '0';
    i -= 1;
  }
  if (i < 0) return { digits: `1${'0'.repeat(n - 1)}`, carry: true };
  kept[i] = String.fromCharCode(kept[i].charCodeAt(0) + 1);
  return { digits: kept.join(''), carry: false };
}

// The shortest digits that read back as the same 64-bit float, found by trying each length in turn: the exact
// digits rounded to that length, read again at 64 bits, and compared with the float itself.
function shortestDigits(bf, exact) {
  if (bf.m === 0n) return { digits: '0', dp: 1 };
  for (let n = 1; n <= 25; n += 1) {
    const rounded = roundSig(exact.digits, n);
    const dp = exact.dp + (rounded.carry ? 1 : 0);
    const text = `0.${rounded.digits}e${dp}`;
    const back = parseFloat(text);
    if (back.m === bf.m && back.e === bf.e) return { digits: rounded.digits.replace(/0+$/, '') || '0', dp };
  }
  return exact;
}

function signOf(bf, spec) {
  if (bf.neg) return '-';
  if (spec.flags.plus) return '+';
  if (spec.flags.space) return ' ';
  return '';
}

const expText = (verb, exp) => {
  const abs = Math.abs(exp);
  return `${verb === 'E' || verb === 'G' ? 'E' : 'e'}${exp < 0 ? '-' : '+'}${abs < 10 ? '0' : ''}${abs}`;
};

// Exponent form from rounded significant digits: one digit, a point and `prec` digits (the point kept under #
// even at precision 0), then the exponent.
function eForm(digits, dp, prec, spec, verb) {
  const frac = digits.slice(1, prec + 1).padEnd(prec, '0');
  const point = prec > 0 || spec.flags.hash ? '.' : '';
  return `${digits[0]}${point}${frac}${expText(verb, dp - 1)}`;
}

// Fixed form: `prec` digits after the point (kept under # at precision 0), from significant digits already
// rounded to the place the precision names.
function fForm(digits, dp, prec, spec) {
  let intPart;
  let fracPart;
  if (dp <= 0) {
    intPart = '0';
    fracPart = `${'0'.repeat(Math.min(-dp, MAX_PREC))}${digits}`;
  } else if (dp >= digits.length) {
    intPart = digits.padEnd(Math.min(dp, MAX_PREC), '0');
    fracPart = '';
  } else {
    intPart = digits.slice(0, dp);
    fracPart = digits.slice(dp);
  }
  fracPart = fracPart.slice(0, prec).padEnd(prec, '0');
  const point = prec > 0 || spec.flags.hash ? '.' : '';
  return `${intPart}${point}${fracPart}`;
}

function formatE(bf, exact, spec) {
  const prec = Math.min(spec.prec ?? 6, MAX_PREC);
  const rounded = roundSig(exact.digits, prec + 1);
  const dp = exact.dp + (rounded.carry ? 1 : 0);
  const digits = rounded.digits.padEnd(prec + 1, '0');
  return padNumeric(signOf(bf, spec), '', eForm(digits, dp, prec, spec, spec.verb), spec);
}

function formatF(bf, exact, spec) {
  const prec = Math.min(spec.prec ?? 6, MAX_PREC);
  const sig = exact.dp + prec;
  const rounded = roundSig(exact.digits, sig);
  const dp = exact.dp + (rounded.carry ? 1 : 0);
  const digits = sig <= 0 && !rounded.carry ? '0' : rounded.digits;
  return padNumeric(signOf(bf, spec), '', fForm(digits, dp, prec, spec), spec);
}

const stripZeros = (s) => (s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s);

function formatG(bf, exact, spec) {
  const verb = spec.verb;
  let digits;
  let dp;
  let prec;
  let threshold;
  if (spec.prec === null && !spec.flags.hash) {
    const shortest = shortestDigits(bf, exact);
    digits = shortest.digits;
    dp = shortest.dp;
    prec = digits.length;
    threshold = 6;
  } else {
    prec = Math.max(1, Math.min(spec.prec ?? 6, MAX_PREC));
    const rounded = roundSig(exact.digits, prec);
    digits = rounded.digits.padEnd(prec, '0');
    dp = exact.dp + (rounded.carry ? 1 : 0);
    threshold = prec;
  }
  const exp = dp - 1;
  let body;
  if (bf.m !== 0n && (exp < -4 || exp >= threshold)) {
    body = eForm(digits, dp, prec - 1, spec, verb);
    if (!spec.flags.hash) body = body.replace(/(\.[0-9]*?)0+(e|E)/, '$1$2').replace(/\.(e|E)/, '$1');
  } else {
    body = fForm(digits, dp, Math.max(0, prec - 1 - exp), spec);
    if (!spec.flags.hash) body = stripZeros(body);
  }
  return padNumeric(signOf(bf, spec), '', body, spec);
}

// The hexadecimal float of %x/%X: 0x1.91eb...p+01, the mantissa's bits in hex, rounded ties-to-even at the
// precision (the fewest digits that hold it exactly without one).
function formatHexFloat(bf, spec) {
  const upper = spec.verb === 'X';
  const sign = signOf(bf, spec);
  if (bf.m === 0n) {
    const prec = Math.min(spec.prec ?? 0, MAX_PREC);
    const frac = prec > 0 ? `.${'0'.repeat(prec)}` : spec.flags.hash ? '.' : '';
    const body = `${upper ? '0X' : '0x'}0${frac}${upper ? 'P' : 'p'}+00`;
    return padNumeric(sign, '', body, spec);
  }
  const bitLen = bf.m.toString(2).length;
  const exp = bf.e + bitLen - 1;
  // The mantissa as hex digits after the point: the bits below the leading one, padded to a nibble boundary.
  const fracBits = bitLen - 1;
  const nibbles = Math.ceil(fracBits / 4);
  const shifted = (bf.m - (1n << BigInt(fracBits))) << BigInt(nibbles * 4 - fracBits);
  let frac = nibbles === 0 ? '' : shifted.toString(16).padStart(nibbles, '0');
  let lead = '1';
  if (spec.prec === null) {
    frac = frac.replace(/0+$/, '');
  } else {
    const prec = Math.min(spec.prec, MAX_PREC);
    if (frac.length > prec) {
      const kept = frac.slice(0, prec);
      const rest = frac.slice(prec);
      const up = rest[0] > '8' || (rest[0] === '8' && (/[1-9a-f]/.test(rest.slice(1))
        || (prec > 0 ? parseInt(kept[prec - 1], 16) % 2 === 1 : true)));
      if (up) {
        let value = (prec === 0 ? 0n : BigInt(`0x${kept}`)) + 1n;
        if (value >= 16n ** BigInt(prec)) {
          lead = '2';
          value = 0n;
        }
        frac = prec === 0 ? '' : value.toString(16).padStart(prec, '0');
      } else {
        frac = kept;
      }
    } else {
      frac = frac.padEnd(prec, '0');
    }
  }
  const point = frac.length > 0 || spec.flags.hash ? '.' : '';
  let body = `${upper ? '0X' : '0x'}${lead}${point}${frac}${upper ? 'P' : 'p'}${exp < 0 ? '-' : '+'}`
    + `${Math.abs(exp) < 10 ? '0' : ''}${Math.abs(exp)}`;
  if (upper) body = body.toUpperCase().replace('0X', '0X');
  return padNumeric(sign, '', body, spec);
}

/** A numeric argument under %e, %E, %f, %F, %g, %G, %x or %X (the hexadecimal float). */
export function formatFloat(arg, spec) {
  const bf = floatOf(arg);
  if (spec.verb === 'x' || spec.verb === 'X') return formatHexFloat(bf, spec);
  const exact = decimalDigits(bf, arg.v.text);
  if (spec.verb === 'e' || spec.verb === 'E') return formatE(bf, exact, spec);
  if (spec.verb === 'f' || spec.verb === 'F') return formatF(bf, exact, spec);
  return formatG(bf, exact, spec);
}

/** The %g-without-precision text of a float argument, as a bad-verb report names its value. */
export function floatText(arg) {
  const spec = { verb: 'g', flags: {}, width: null, prec: null };
  return formatFloat(arg, spec);
}
