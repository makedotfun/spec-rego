// L038-arith: Arithmetic: `+ - * / %` and unary minus, exact over arbitrary-precision numbers, set difference, the
// text of a result. Its row is in DESIGN.md "Leaves".
//
// OPA's arithmetic (topdown/arithmetic.go) runs in the narrowest form that holds both operands exactly: an int in the
// int32 window (so that a product fits an int64), then a big.Int, then a big.Float. Each operator spells out its
// behaviour in each form, and the result is handed back in the narrowest form it fits:
//
// - plus, minus (of numbers) and mul never fail on numbers: an int result of the small form, an exact big.Int of two
//   whole numbers, or a 64-bit float;
// - div is exact only on ints where the divisor divides the dividend, and a zero divisor is `divide by zero`;
// - rem is only for whole operands, with `modulo by zero` and `modulo on floating-point number` its two refusals;
// - minus of two sets is their difference, and minus of one number and one set refuses the second operand.
//
// The seed's L005-eval answers these five names itself, as a stopgap (eval/eval/builtins.js SIMPLE_BUILTINS). That
// stopgap divides in decimal and falls back to a double, so it is not OPA's answer: this module retires the names from
// SIMPLE_BUILTINS, and from then on the evaluator's builtin table (arity, output argument, strict errors and all)
// calls the functions below.

import { SIMPLE_BUILTINS } from '../eval/eval/builtins.js';
import { defineBuiltin } from '../core/registry.js';
import { builtinError, operandTypeError } from '../core/operands.js';
import { decimalOf, num } from '../core/number.js';
import { isNumber, isSet, setOf } from '../core/value.js';
import {
  add as addFloats,
  divide as divideFloats,
  fromText,
  isZero,
  multiply as multiplyFloats,
  subtract as subtractFloats,
  textOf,
} from './arith/float.js';

const NAMES = ['plus', 'minus', 'mul', 'div', 'rem'];
for (const name of NAMES) SIMPLE_BUILTINS.delete(name);

const SMALL_MAX = 2147483647n;
const SMALL_MIN = -2147483648n;

// The value OPA's small-int form reads from `n`, or null: util.Atoi64 (a sign, then at most 19 characters of digits
// with at most one dot and only zeros after it) inside the int32 window.
function smallOf(n) {
  const body = n.text.startsWith('-') ? n.text.slice(1) : n.text;
  if (body.length === 0 || body.length > 19) return null;
  let seenDot = false;
  let value = 0n;
  for (const ch of body) {
    if (ch === '.') {
      if (seenDot) return null;
      seenDot = true;
      continue;
    }
    if (ch < '0' || ch > '9') return null;
    const digit = BigInt(ch.charCodeAt(0) - 48);
    if (seenDot && digit !== 0n) return null;
    if (!seenDot) value = value * 10n + digit;
  }
  const signed = n.text.startsWith('-') ? -value : value;
  return signed >= SMALL_MIN && signed <= SMALL_MAX ? signed : null;
}

// `n` as an exact whole bigint, or null when its value is not whole (builtins.NumberToInt).
function wholeOf(n) {
  const d = decimalOf(n);
  if (d.sign === 0) return 0n;
  if (d.exp < BigInt(d.digits.length)) return null;
  return BigInt(d.sign) * BigInt(d.digits) * 10n ** (d.exp - BigInt(d.digits.length));
}

// The 64-bit float of `n`, and the Rego number of a float's text.
const floatOf = (n) => fromText(n.text);
const numberOf = (f) => num(textOf(f));

function smallNumber(value) {
  return num(value);
}

function plusNumbers(a, b) {
  const x = smallOf(a);
  const y = smallOf(b);
  if (x !== null && y !== null) return smallNumber(x + y);
  const xi = wholeOf(a);
  const yi = wholeOf(b);
  if (xi !== null && yi !== null) return num(xi + yi);
  return numberOf(addFloats(floatOf(a), floatOf(b)));
}

function minusNumbers(a, b) {
  const x = smallOf(a);
  const y = smallOf(b);
  if (x !== null && y !== null) return smallNumber(x - y);
  const xi = wholeOf(a);
  const yi = wholeOf(b);
  if (xi !== null && yi !== null) return num(xi - yi);
  return numberOf(subtractFloats(floatOf(a), floatOf(b)));
}

function mulNumbers(a, b) {
  const x = smallOf(a);
  const y = smallOf(b);
  if (x !== null && y !== null) return smallNumber(x * y);
  const xi = wholeOf(a);
  const yi = wholeOf(b);
  if (xi !== null && yi !== null) return num(xi * yi);
  return numberOf(multiplyFloats(floatOf(a), floatOf(b)));
}

function divNumbers(a, b) {
  const x = smallOf(a);
  const y = smallOf(b);
  if (x !== null && y !== null) {
    if (y === 0n) throw builtinError('div', 'divide by zero');
    if (x !== 0n && x % y === 0n) return smallNumber(x / y);
  }
  const divisor = floatOf(b);
  if (isZero(divisor)) throw builtinError('div', 'divide by zero');
  return numberOf(divideFloats(floatOf(a), divisor));
}

function remNumbers(a, b) {
  const x = smallOf(a);
  const y = smallOf(b);
  if (x !== null && y !== null) {
    if (y === 0n) throw builtinError('rem', 'modulo by zero');
    return smallNumber(x % y);
  }
  const xi = wholeOf(a);
  const yi = wholeOf(b);
  if (xi !== null && yi !== null) {
    if (yi === 0n) throw builtinError('rem', 'modulo by zero');
    return num(xi % yi);
  }
  throw builtinError('rem', 'modulo on floating-point number');
}

function setDifference(a, b) {
  return setOf(a.values().filter((value) => !b.has(value)));
}

function minusOperands(a, b) {
  if (isNumber(a) && isNumber(b)) return minusNumbers(a, b);
  if (isSet(a) && isSet(b)) return setDifference(a, b);
  if (!isNumber(a) && !isSet(a)) throw operandTypeError('minus', 1, a, 'number', 'set');
  if (isNumber(b)) throw operandTypeError('minus', 2, b, 'set');
  throw operandTypeError('minus', 2, b, 'number');
}

function numberOperand(name, pos, value) {
  if (!isNumber(value)) throw operandTypeError(name, pos, value, 'number');
  return value;
}

function bothNumbers(name, args) {
  const a = numberOperand(name, 1, args[0]);
  const b = numberOperand(name, 2, args[1]);
  return [a, b];
}

defineBuiltin('plus', {
  fn: (args) => {
    const [a, b] = bothNumbers('plus', args);
    return plusNumbers(a, b);
  },
});
defineBuiltin('minus', { fn: ([a, b]) => minusOperands(a, b) });
defineBuiltin('mul', {
  fn: (args) => {
    const [a, b] = bothNumbers('mul', args);
    return mulNumbers(a, b);
  },
});
defineBuiltin('div', {
  fn: (args) => {
    const [a, b] = bothNumbers('div', args);
    return divNumbers(a, b);
  },
});
defineBuiltin('rem', {
  fn: (args) => {
    const [a, b] = bothNumbers('rem', args);
    return remNumbers(a, b);
  },
});

// add(a, b): the RegoNumber a + b.
export function add(a, b) {
  return plusNumbers(a, b);
}

// subtract(a, b): the RegoNumber a - b.
export function subtract(a, b) {
  return minusNumbers(a, b);
}

// multiply(a, b): the RegoNumber a * b.
export function multiply(a, b) {
  return mulNumbers(a, b);
}

// divide(a, b): the RegoNumber a / b; throws div's errors.
export function divide(a, b) {
  return divNumbers(a, b);
}
