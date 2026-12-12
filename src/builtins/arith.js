// L038-arith: Arithmetic: `+ - * / %` and unary minus, exact over arbitrary-precision numbers, set
// difference, the text of a result. Its row is in DESIGN.md "Leaves".
//
// Addition, subtraction and multiplication are exact decimal arithmetic over the operands' own texts, however
// many digits they carry: 1e20 + 1 is 100000000000000000001 and 0.1 + 0.2 is 0.3. The text of a result is the
// plain decimal of its value with no trailing zeros and no exponent: 1.0 + 1 is 2, 2.50 * 2 is 5. Division
// is exact when the quotient terminates (10 / 4 is 2.5, 1e109 / 1e100 is 1000000000) and otherwise the
// float64 quotient OPA prints (1 / 3 is 0.3333333333333333); a zero divisor is the builtin error
// `div: divide by zero`. Remainder is integer remainder with the dividend's sign; a zero divisor is
// `rem: modulo by zero` and a non-integer operand `rem: modulo on floating-point number`.
// Minus over two sets is set difference. A wrong operand type is the type error of the catalogue's
// declaration; for minus the second operand must be of the first's kind, number or set.
//
// L005-eval answers these five names inside the evaluator (SIMPLE_BUILTINS) as a stopgap until this leaf
// lands, leaving set difference and wrong types undefined; this module retires the names from there, as the
// comparison leaf does, so the evaluator's builtin-table path calls the functions below.

import { SIMPLE_BUILTINS } from '../eval/eval/builtins.js';
import { decimalOf, isInteger, num, toBigInt, toFloat } from '../core/number.js';
import { builtinError, operandOf, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isNumber, isSet, setOf } from '../core/value.js';

for (const name of ['plus', 'minus', 'mul', 'div', 'rem']) SIMPLE_BUILTINS.delete(name);

// A number as {coeff, scale}: value = coeff x 10^-scale, coeff a signed bigint, scale a bigint.
function scaledOf(n) {
  const d = decimalOf(n);
  if (d.sign === 0) return { coeff: 0n, scale: 0n };
  return { coeff: BigInt(d.sign) * BigInt(d.digits), scale: BigInt(d.digits.length) - d.exp };
}

function numberOfScaled({ coeff, scale }) {
  if (coeff === 0n) return num('0');
  let c = coeff;
  let s = scale;
  while (s > 0n && c % 10n === 0n) {
    c /= 10n;
    s -= 1n;
  }
  const digits = (c < 0n ? -c : c).toString();
  let text;
  if (s <= 0n) text = digits + '0'.repeat(Number(-s));
  else if (BigInt(digits.length) > s) text = `${digits.slice(0, digits.length - Number(s))}.${digits.slice(digits.length - Number(s))}`;
  else text = `0.${'0'.repeat(Number(s) - digits.length)}${digits}`;
  return num(c < 0n ? `-${text}` : text);
}

function aligned(a, b) {
  const x = scaledOf(a);
  const y = scaledOf(b);
  const scale = x.scale > y.scale ? x.scale : y.scale;
  return [x.coeff * 10n ** (scale - x.scale), y.coeff * 10n ** (scale - y.scale), scale];
}

/** The exact sum of the Rego numbers `a` and `b`. */
export function add(a, b) {
  const [x, y, scale] = aligned(a, b);
  return numberOfScaled({ coeff: x + y, scale });
}

/** The exact difference of the Rego numbers `a` and `b`. */
export function subtract(a, b) {
  const [x, y, scale] = aligned(a, b);
  return numberOfScaled({ coeff: x - y, scale });
}

/** The exact product of the Rego numbers `a` and `b`. */
export function multiply(a, b) {
  const x = scaledOf(a);
  const y = scaledOf(b);
  return numberOfScaled({ coeff: x.coeff * y.coeff, scale: x.scale + y.scale });
}

/** The quotient of the Rego numbers `a` and `b`: exact when it terminates, else the float64 quotient. */
export function divide(a, b) {
  if (decimalOf(b).sign === 0) throw builtinError('div', 'divide by zero');
  const x = scaledOf(a);
  const y = scaledOf(b);
  // Exact when the quotient terminates within 60 fractional digits past the operands' own scales.
  const coeff = x.coeff * 10n ** 60n;
  if (coeff % y.coeff === 0n) {
    return numberOfScaled({ coeff: coeff / y.coeff, scale: 60n + x.scale - y.scale });
  }
  return num(toFloat(a) / toFloat(b));
}

function remainder(a, b) {
  if (!isInteger(a) || !isInteger(b)) throw builtinError('rem', 'modulo on floating-point number');
  const y = toBigInt(b);
  if (y === 0n) throw builtinError('rem', 'modulo by zero');
  return num(toBigInt(a) % y);
}

function numbers(name, [a, b]) {
  operandOf(name, 1, a, 'number');
  operandOf(name, 2, b, 'number');
  return [a, b];
}

function minus([a, b]) {
  if (isSet(a)) {
    if (!isSet(b)) throw operandTypeError('minus', 2, b, 'set');
    return setOf(a.values().filter((v) => !b.has(v)));
  }
  if (!isNumber(a)) throw operandTypeError('minus', 1, a, 'number', 'set');
  if (!isNumber(b)) throw operandTypeError('minus', 2, b, 'number');
  return subtract(a, b);
}

defineBuiltin('plus', { fn: (args) => add(...numbers('plus', args)) });
defineBuiltin('minus', { fn: minus });
defineBuiltin('mul', { fn: (args) => multiply(...numbers('mul', args)) });
defineBuiltin('div', { fn: (args) => divide(...numbers('div', args)) });
defineBuiltin('rem', { fn: (args) => remainder(...numbers('rem', args)) });
