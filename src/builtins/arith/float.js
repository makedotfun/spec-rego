// Go math/big.Float arithmetic at 64-bit precision, as OPA uses it for
// non-integer arithmetic: operands are parsed with SetString on a
// zero-precision receiver (precision becomes 64), the operation receiver
// takes the larger operand precision (64), rounding is to-nearest-even,
// and results print with Text('f', -1) when integral, Text('g', -1)
// otherwise. A float here is {sign, mantissa, exp} with value
// sign * mantissa * 2**exp and a 64-bit mantissa (zero: mantissa 0n).

import { decimalOf, num } from '../../core/number.js';

const PREC = 64n;

function bitLength(x) {
  return x === 0n ? 0 : x.toString(2).length;
}

// Round the positive fraction p/q to a 64-bit mantissa, ties to even.
function roundFraction(sign, p, q) {
  if (p === 0n) return { sign, mantissa: 0n, exp: 0 };
  // Binary exponent E with 2**(E-1) <= p/q < 2**E.
  let e = bitLength(p) - bitLength(q) + 1;
  const k = e - 1;
  const below = k >= 0 ? p < q << BigInt(k) : p << BigInt(-k) < q;
  if (below) e -= 1;
  // Mantissa is round(p/q / 2**(e-64)).
  const shift = BigInt(e) - PREC;
  let numer = p;
  let denom = q;
  if (shift >= 0n) denom <<= shift;
  else numer <<= -shift;
  let mantissa = numer / denom;
  const rest = numer % denom;
  const twice = rest * 2n;
  if (twice > denom || (twice === denom && (mantissa & 1n) === 1n)) {
    mantissa += 1n;
  }
  let exp = e - 64;
  if (mantissa === 1n << PREC) {
    mantissa >>= 1n;
    exp += 1;
  }
  return { sign, mantissa, exp };
}

// Parse a RegoNumber the way big.Float.SetString does at precision 64.
export function floatOf(n) {
  const d = decimalOf(n);
  if (d.digits === '') {
    // decimalOf reports sign 0 for zero; the text keeps the minus.
    return { sign: n.text.startsWith('-') ? -1 : 1, mantissa: 0n, exp: 0 };
  }
  const digits = BigInt(d.digits);
  const k = d.exp - BigInt(d.digits.length);
  let p = digits;
  let q = 1n;
  if (k >= 0n) p *= 10n ** k;
  else q = 10n ** -k;
  return roundFraction(d.sign, p, q);
}

function fractionOf(f) {
  if (f.mantissa === 0n) return [0n, 1n];
  if (f.exp >= 0) return [f.mantissa << BigInt(f.exp), 1n];
  return [f.mantissa, 1n << BigInt(-f.exp)];
}

function signed(sign, p, q) {
  if (p === 0n) return { sign, mantissa: 0n, exp: 0 };
  return roundFraction(p < 0n ? -sign : sign, p < 0n ? -p : p, q);
}

export function floatAdd(a, b) {
  const [ap, aq] = fractionOf(a);
  const [bp, bq] = fractionOf(b);
  const p = BigInt(a.sign) * ap * bq + BigInt(b.sign) * bp * aq;
  const zeroSign = a.sign === b.sign ? a.sign : 1;
  return signed(zeroSign, p, aq * bq);
}

export function floatSub(a, b) {
  return floatAdd(a, { sign: -b.sign, mantissa: b.mantissa, exp: b.exp });
}

export function floatMul(a, b) {
  const [ap, aq] = fractionOf(a);
  const [bp, bq] = fractionOf(b);
  return signed(a.sign * b.sign, ap * bp, aq * bq);
}

export function floatDiv(a, b) {
  const [ap, aq] = fractionOf(a);
  const [bp, bq] = fractionOf(b);
  return signed(a.sign * b.sign, ap * bq, aq * bp);
}

export function floatIsInteger(f) {
  if (f.mantissa === 0n || f.exp >= 0) return true;
  return f.mantissa % (1n << BigInt(-f.exp)) === 0n;
}

// Exact decimal digits of mantissa * 2**exp: value is 0.digits * 10**exp10
// with no trailing zeros, matching Go's decimal type.
function exactDecimal(mantissa, exp) {
  let digits;
  let exp10;
  if (exp >= 0) {
    digits = (mantissa << BigInt(exp)).toString();
    exp10 = digits.length;
  } else {
    digits = (mantissa * 5n ** BigInt(-exp)).toString();
    exp10 = digits.length + exp;
  }
  let end = digits.length;
  while (end > 1 && digits[end - 1] === '0') end -= 1;
  return { digits: digits.slice(0, end), exp: exp10 };
}

function digitAt(d, i) {
  return i < d.digits.length ? d.digits.charCodeAt(i) - 48 : 0;
}

function roundDown(d, n) {
  let end = n;
  while (end > 0 && d.digits[end - 1] === '0') end -= 1;
  return { digits: d.digits.slice(0, end), exp: d.exp };
}

function roundUp(d, n) {
  const chars = d.digits.slice(0, n).split('');
  let i = n - 1;
  while (i >= 0 && chars[i] === '9') i -= 1;
  if (i < 0) return { digits: '1', exp: d.exp + 1 };
  chars[i] = String.fromCharCode(chars[i].charCodeAt(0) + 1);
  return { digits: chars.slice(0, i + 1).join(''), exp: d.exp };
}

function roundNearest(d, n) {
  if (n >= d.digits.length) return d;
  const digit = digitAt(d, n);
  let up;
  if (digit === 5 && n + 1 === d.digits.length) {
    up = n > 0 && digitAt(d, n - 1) % 2 === 1;
  } else {
    up = digit >= 5;
  }
  return up ? roundUp(d, n) : roundDown(d, n);
}

// Shortest decimal that rounds back to f at 64-bit precision, following
// Go's roundShortest interval walk.
function shortestDecimal(f) {
  const d = exactDecimal(f.mantissa, f.exp);
  const scaled = f.mantissa << 1n;
  const lower = exactDecimal(scaled - 1n, f.exp - 1);
  const upper = exactDecimal(scaled + 1n, f.exp - 1);
  const inclusive = (f.mantissa & 1n) === 0n;
  for (let i = 0; i < d.digits.length; i += 1) {
    const m = digitAt(d, i);
    const l = digitAt(lower, i);
    const u = digitAt(upper, i);
    const okDown = l !== m || (inclusive && i + 1 === lower.digits.length);
    const okUp =
      m !== u && (inclusive || m + 1 < u || i + 1 < upper.digits.length);
    if (okDown && okUp) return roundNearest(d, i + 1);
    if (okDown) return roundDown(d, i + 1);
    if (okUp) return roundUp(d, i + 1);
  }
  return d;
}

function formatF(d) {
  if (d.exp <= 0) return `0.${'0'.repeat(-d.exp)}${d.digits}`;
  if (d.exp >= d.digits.length) {
    return d.digits + '0'.repeat(d.exp - d.digits.length);
  }
  return `${d.digits.slice(0, d.exp)}.${d.digits.slice(d.exp)}`;
}

function formatE(d) {
  const rest = d.digits.length > 1 ? `.${d.digits.slice(1)}` : '';
  const exp = d.exp - 1;
  const sign = exp < 0 ? '-' : '+';
  const magnitude = String(exp < 0 ? -exp : exp).padStart(2, '0');
  return `${d.digits[0]}${rest}e${sign}${magnitude}`;
}

// FloatToNumber: Text('f', -1) for integral values, Text('g', -1) else.
export function numberOfFloat(f) {
  if (f.mantissa === 0n) return num(f.sign < 0 ? '-0' : '0');
  const d = shortestDecimal(f);
  let text;
  if (floatIsInteger(f)) {
    text = formatF(d);
  } else {
    const exp = d.exp - 1;
    text = exp < -4 || exp >= 6 ? formatE(d) : formatF(d);
  }
  return num(f.sign < 0 ? `-${text}` : text);
}
