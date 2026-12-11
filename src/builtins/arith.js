// L038: integer arithmetic is exact; fractional arithmetic follows math/big.Float
// at its default 64-bit precision, including shortest decimal text and signed zero.
import { SIMPLE_BUILTINS } from '../eval/eval/builtins.js';
import { defineBuiltin } from '../core/registry.js';
import { decimalOf, isInteger, num } from '../core/number.js';
import { isNumber, isSet, setOf } from '../core/value.js';
import { builtinError, operandOf, operandTypeError } from '../core/operands.js';

const NAMES = ['plus', 'minus', 'mul', 'div', 'rem'];
for (const name of NAMES) SIMPLE_BUILTINS.delete(name);

function integer(n) {
  const d = decimalOf(n);
  if (!d.sign) return 0n;
  return BigInt(d.sign) * BigInt(d.digits) * 10n ** (d.exp - BigInt(d.digits.length));
}

function abs(n) {
  return n < 0n ? -n : n;
}

// Round a positive rational to nearest, ties to even.
function nearest(n, d) {
  const q = n / d;
  const twice = (n % d) * 2n;
  return q + (twice > d || (twice === d && q % 2n !== 0n) ? 1n : 0n);
}

function shift(n, d, e) {
  return e >= 0 ? [n << BigInt(e), d] : [n, d << BigInt(-e)];
}

// A float is sign * mantissa * 2^exponent, with a 64-bit mantissa.
function rounded(n, d, negative = false) {
  const neg = n < 0n || (n === 0n && negative);
  n = abs(n);
  if (n === 0n) return { m: 0n, e: 0, neg };
  let log = n.toString(2).length - d.toString(2).length;
  const [x, y] = shift(n, d, -log);
  if (x < y) log -= 1;
  let e = log - 63;
  let m = nearest(...shift(n, d, -e));
  if (m === 1n << 64n) {
    m >>= 1n;
    e += 1;
  }
  return { m, e, neg };
}

function float(n) {
  const d = decimalOf(n);
  const power = d.exp - BigInt(d.digits.length);
  const c = BigInt(d.sign) * BigInt(d.digits || '0');
  if (power >= 0n) return rounded(c * 10n ** power, 1n, n.text.startsWith('-'));
  return rounded(c, 10n ** -power, n.text.startsWith('-'));
}

function rational(f) {
  const [n, d] = shift(f.m, 1n, f.e);
  return [f.neg ? -n : n, d];
}

function operate(name, a, b) {
  const x = float(a);
  const y = float(b);
  const [xn, xd] = rational(x);
  const [yn, yd] = rational(y);
  if (name === 'div') {
    if (yn === 0n) throw builtinError(name, 'divide by zero');
    return rounded(xn * abs(yd) * (yn < 0n ? -1n : 1n), xd * abs(yn), x.neg !== y.neg);
  }
  if (name === 'mul') return rounded(xn * yn, xd * yd, x.neg !== y.neg);
  const sub = name === 'minus';
  const n = xn * yd + (sub ? -yn : yn) * xd;
  return rounded(n, xd * yd, x.neg && (sub ? !y.neg : y.neg));
}

// Exact decimal digits of a binary float, with a decimal exponent on the integer.
function decimal(f) {
  let c = f.m;
  let e = 0;
  if (f.e >= 0) c <<= BigInt(f.e);
  else {
    c *= 5n ** BigInt(-f.e);
    e = f.e;
  }
  let digits = c.toString();
  const trimmed = digits.replace(/0+$/, '');
  e += digits.length - trimmed.length;
  digits = trimmed;
  return { digits, e };
}

// Go's shortest conversion uses the symmetric half-ulp interval, inclusive for
// an even mantissa. Test decimal candidates with integer cross multiplication.
function within(c, power, f) {
  let n = c;
  let d = 1n;
  if (power >= 0) n *= 10n ** BigInt(power);
  else d = 10n ** BigInt(-power);
  const [fn, fd] = shift(f.m, 1n, f.e);
  const [hn, hd] = shift(1n, 1n, f.e - 1);
  const delta = abs(n * fd - fn * d) * hd;
  const bound = hn * d * fd;
  return delta < bound || (delta === bound && f.m % 2n === 0n);
}

function shortest(f) {
  const { digits, e } = decimal(f);
  const all = BigInt(digits);
  for (let k = 1; k <= digits.length; k++) {
    const power = e + digits.length - k;
    const unit = 10n ** BigInt(digits.length - k);
    const down = all / unit;
    const up = down + 1n;
    const low = within(down, power, f);
    const high = within(up, power, f);
    if (low || high) {
      const c = low && high ? nearest(all, unit) : low ? down : up;
      const s = c.toString();
      return { digits: s.replace(/0+$/, ''), point: s.length + power };
    }
  }
}

function text(f) {
  if (!f.m) return num(f.neg ? '-0' : '0');
  const { digits, point } = shortest(f);
  const integral = f.e >= 0 || f.m % (1n << BigInt(-f.e)) === 0n;
  let out;
  if (!integral && (point <= -4 || point > 6)) {
    const exp = point - 1;
    const tail = digits.length > 1 ? `.${digits.slice(1)}` : '';
    out = `${digits[0]}${tail}e${exp < 0 ? '-' : '+'}${String(Math.abs(exp)).padStart(2, '0')}`;
  } else if (point <= 0) out = `0.${'0'.repeat(-point)}${digits}`;
  else if (point >= digits.length) out = digits + '0'.repeat(point - digits.length);
  else out = `${digits.slice(0, point)}.${digits.slice(point)}`;
  return num(f.neg ? `-${out}` : out);
}

function calculate(name, a, b) {
  if (name !== 'div' && isInteger(a) && isInteger(b)) {
    const x = integer(a);
    const y = integer(b);
    if (name === 'plus') return num(x + y);
    if (name === 'minus') return num(x - y);
    if (name === 'mul') return num(x * y);
    if (y === 0n) throw builtinError(name, 'modulo by zero');
    return num(x % y);
  }
  if (name === 'rem') throw builtinError(name, 'modulo on floating-point number');
  // OPA's division fast path accepts only literal integers in the int32 window.
  if (name === 'div' && /^-?\d+$/.test(a.text) && /^-?\d+$/.test(b.text)) {
    const x = BigInt(a.text);
    const y = BigInt(b.text);
    if (x >= -2147483648n && x <= 2147483647n && y >= -2147483648n && y <= 2147483647n) {
      if (y === 0n) throw builtinError(name, 'divide by zero');
      if (x !== 0n && x % y === 0n) return num(x / y);
    }
  }
  return text(operate(name, a, b));
}

/** The arithmetic exports take RegoNumbers and return a RegoNumber. */
export function add(a, b) { return calculate('plus', a, b); }
export function subtract(a, b) { return calculate('minus', a, b); }
export function multiply(a, b) { return calculate('mul', a, b); }
export function divide(a, b) { return calculate('div', a, b); }

function minus(a, b) {
  if (isNumber(a) && isNumber(b)) return subtract(a, b);
  if (isSet(a) && isSet(b)) return setOf([...a].filter((v) => !b.has(v)));
  if (!isNumber(a) && !isSet(a)) throw operandTypeError('minus', 1, a, 'number', 'set');
  throw operandTypeError('minus', 2, b, isNumber(b) ? 'set' : 'number');
}

for (const name of NAMES) {
  defineBuiltin(name, { fn: ([a, b]) => {
    if (name === 'minus') return minus(a, b);
    operandOf(name, 1, a, 'number');
    operandOf(name, 2, b, 'number');
    return calculate(name, a, b);
  } });
}
