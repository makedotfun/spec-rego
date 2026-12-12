// L038-arith: Arithmetic: `+ - * / %` and unary minus, exact over arbitrary-precision numbers, set difference, the
// text of a result. Its row is in DESIGN.md "Leaves".
//
// OPA's arithmetic (topdown/arithmetic.go over math/big): plus, minus and mul are exact decimal arithmetic over the
// operands' texts — no double ever rounds them — and the result's text is the exact value in plain decimal notation,
// trailing zeros trimmed (`1.50 + 1.50` is `3`, `1e3 * 1e3` is `1000000`, never an exponent). div is exact when the
// quotient's decimal terminates; when it does not, OPA prints the double quotient's shortest text (`1 / 3` is
// `0.3333333333333333`). Dividing by zero is eval_builtin_error `div: divide by zero`. rem is over integers only:
// a non-integer operand is `rem: modulo on floating-point number`, a zero divisor `rem: modulo by zero`, and the
// result takes the dividend's sign, as Go's big.Int Rem does. minus over two sets is set difference; mixing a number
// and a set is an operand type error naming the second operand's wanted type. Unary minus reaches here as
// `minus(0, x)`, so it needs no case of its own.
//
// L005-eval answers these five names inside the evaluator (eval/eval/builtins.js SIMPLE_BUILTINS) as a stopgap until
// this leaf lands, and that stopgap leaves set difference undefined and refuses no operand type. Registering the table
// entries alone would never be reached, so this module also retires the five names from SIMPLE_BUILTINS: from then on
// the evaluator's builtin-table path (output argument, strict errors and all) calls the functions below, which is the
// form DESIGN.md "Builtins" gives a builtin.

import { SIMPLE_BUILTINS } from '../eval/eval/builtins.js';
import { decimalOf, num, toBigInt, toFloat } from '../core/number.js';
import { builtinError, operandOf, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isNumber, isSet, setOf } from '../core/value.js';

const NAMES = ['plus', 'minus', 'mul', 'div', 'rem'];
for (const name of NAMES) SIMPLE_BUILTINS.delete(name);

// A number as {coeff, scale}: value = coeff x 10^-scale, coeff a signed bigint, scale a bigint (negative for a
// number like 1e3, whose coeff is 1 and scale -3).
function scaledOf(n) {
  const d = decimalOf(n);
  if (d.sign === 0) return { coeff: 0n, scale: 0n };
  return { coeff: BigInt(d.sign) * BigInt(d.digits), scale: BigInt(d.digits.length) - d.exp };
}

// The RegoNumber of coeff x 10^-scale, its text the exact value in plain decimal notation: no exponent, no trailing
// zero in the fraction, zero as `0` (never `-0`).
function numberOfScaled(coeff, scale) {
  if (coeff === 0n) return num('0');
  let c = coeff;
  let s = scale;
  while (s > 0n && c % 10n === 0n) {
    c /= 10n;
    s -= 1n;
  }
  const neg = c < 0n;
  const digits = (neg ? -c : c).toString();
  let text;
  if (s <= 0n) text = digits + '0'.repeat(Number(-s));
  else if (BigInt(digits.length) > s) text = `${digits.slice(0, digits.length - Number(s))}.${digits.slice(digits.length - Number(s))}`;
  else text = `0.${'0'.repeat(Number(s) - digits.length)}${digits}`;
  return num(neg ? `-${text}` : text);
}

/** add(a, b): the RegoNumber a + b, exactly. */
export function add(a, b) {
  const x = scaledOf(a);
  const y = scaledOf(b);
  const scale = x.scale > y.scale ? x.scale : y.scale;
  return numberOfScaled(x.coeff * 10n ** (scale - x.scale) + y.coeff * 10n ** (scale - y.scale), scale);
}

/** subtract(a, b): the RegoNumber a - b, exactly. */
export function subtract(a, b) {
  const x = scaledOf(a);
  const y = scaledOf(b);
  const scale = x.scale > y.scale ? x.scale : y.scale;
  return numberOfScaled(x.coeff * 10n ** (scale - x.scale) - y.coeff * 10n ** (scale - y.scale), scale);
}

/** multiply(a, b): the RegoNumber a * b, exactly. */
export function multiply(a, b) {
  const x = scaledOf(a);
  const y = scaledOf(b);
  return numberOfScaled(x.coeff * y.coeff, x.scale + y.scale);
}

/**
 * divide(a, b): the RegoNumber a / b; throws div's errors. Exact when the quotient's decimal terminates within
 * thirty digits past the operands' own scales; otherwise the double quotient OPA prints, unless that overflows or
 * underflows, where thirty digits of the exact quotient stand.
 */
export function divide(a, b) {
  if (decimalOf(b).sign === 0) throw builtinError('div', 'divide by zero');
  const x = scaledOf(a);
  const y = scaledOf(b);
  const coeff = x.coeff * 10n ** 30n;
  const scale = 30n + x.scale - y.scale;
  if (coeff % y.coeff === 0n) return numberOfScaled(coeff / y.coeff, scale);
  const q = toFloat(a) / toFloat(b);
  if (Number.isFinite(q) && q !== 0) return num(q);
  return numberOfScaled(coeff / y.coeff, scale);
}

function remainder(a, b) {
  const x = toBigInt(a);
  const y = toBigInt(b);
  if (x === null || y === null) throw builtinError('rem', 'modulo on floating-point number');
  if (y === 0n) throw builtinError('rem', 'modulo by zero');
  return num(x % y);
}

function numbers(name, a, b) {
  operandOf(name, 1, a, 'number');
  operandOf(name, 2, b, 'number');
}

defineBuiltin('plus', {
  fn: ([a, b]) => {
    numbers('plus', a, b);
    return add(a, b);
  },
});

defineBuiltin('minus', {
  fn: ([a, b]) => {
    operandOf('minus', 1, a, 'number', 'set');
    if (isSet(a)) {
      if (!isSet(b)) throw operandTypeError('minus', 2, b, 'set');
      return setOf(a.values().filter((v) => !b.has(v)));
    }
    if (!isNumber(b)) throw operandTypeError('minus', 2, b, 'number');
    return subtract(a, b);
  },
});

defineBuiltin('mul', {
  fn: ([a, b]) => {
    numbers('mul', a, b);
    return multiply(a, b);
  },
});

defineBuiltin('div', {
  fn: ([a, b]) => {
    numbers('div', a, b);
    return divide(a, b);
  },
});

defineBuiltin('rem', {
  fn: ([a, b]) => {
    numbers('rem', a, b);
    return remainder(a, b);
  },
});
