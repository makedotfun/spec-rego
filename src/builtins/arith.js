// L038-arith: Arithmetic: `+ - * / %` and unary minus, exact over arbitrary-precision numbers,
// set difference, the text of a result (DESIGN.md "Leaves"). The value functions here are the
// leaf's own builtins (`plus`, `minus`, `mul`, `div`, `rem`), registered below; the calls are
// answered where every evaluation funnels through, in src/core/eval.js, which evaluates the
// arguments, matches the output term and applies the strict-builtin-errors switch.

import { CODES, RegoError, regoError } from '../core/errors.js';
import { defineBuiltin } from '../core/registry.js';
import { decimalOf, isInteger, num, toBigInt, toFloat } from '../core/number.js';
import { isNumber, isSet, setOf, typeName } from '../core/value.js';

const LEAF = 'L038-arith';

// A number as {coeff, scale}: value = coeff x 10^-scale, coeff a signed bigint.
function scaledOf(n) {
  const d = decimalOf(n);
  if (d.sign === 0) return { coeff: 0n, scale: 0n };
  const scale = BigInt(d.digits.length) - d.exp;
  return { coeff: BigInt(d.sign) * BigInt(d.digits), scale };
}

function numberOfScaled({ coeff, scale }) {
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

const typeError = (name) => regoError(CODES.type, `${name}: invalid argument(s)`);

/** minus(a, b): b taken from a — set difference of two sets, else exact subtraction. */
export function subtract(a, b) {
  if (isSet(a)) {
    if (!isSet(b)) throw regoError(CODES.evalType, `minus: operand 2 must be set but got ${typeName(b)}`);
    return setOf(a.values().filter((v) => !b.has(v)));
  }
  if (isSet(b)) throw regoError(CODES.evalType, `minus: operand 2 must be number but got set`);
  if (!isNumber(a) || !isNumber(b)) throw typeError('minus');
  const x = scaledOf(a);
  const y = scaledOf(b);
  const scale = x.scale > y.scale ? x.scale : y.scale;
  const cx = x.coeff * 10n ** (scale - x.scale);
  const cy = y.coeff * 10n ** (scale - y.scale);
  return numberOfScaled({ coeff: cx - cy, scale });
}

/** add(a, b): the exact sum of two numbers. */
export function add(a, b) {
  if (!isNumber(a) || !isNumber(b)) throw typeError('plus');
  const x = scaledOf(a);
  const y = scaledOf(b);
  const scale = x.scale > y.scale ? x.scale : y.scale;
  const cx = x.coeff * 10n ** (scale - x.scale);
  const cy = y.coeff * 10n ** (scale - y.scale);
  return numberOfScaled({ coeff: cx + cy, scale });
}

/** multiply(a, b): the exact product of two numbers. */
export function multiply(a, b) {
  if (!isNumber(a) || !isNumber(b)) throw typeError('mul');
  const x = scaledOf(a);
  const y = scaledOf(b);
  return numberOfScaled({ coeff: x.coeff * y.coeff, scale: x.scale + y.scale });
}

/** divide(a, b): the exact quotient when it terminates, else the double OPA prints. */
export function divide(a, b) {
  if (!isNumber(a) || !isNumber(b)) throw typeError('div');
  if (toFloat(b) === 0) {
    throw new RegoError([{ code: CODES.evalBuiltin, message: 'div: divide by zero' }]);
  }
  const x = scaledOf(a);
  const y = scaledOf(b);
  let coeff = x.coeff * 10n ** 30n;
  const denom = y.coeff;
  const scale = 30n + x.scale - y.scale;
  if (coeff % denom === 0n) return numberOfScaled({ coeff: coeff / denom, scale });
  return num(toFloat(a) / toFloat(b));
}

/** remainder(a, b): a % b over integers; a floating-point operand or a zero modulus is a builtin error. */
export function remainder(a, b) {
  if (!isNumber(a) || !isNumber(b)) throw typeError('rem');
  const x = toBigInt(a);
  const y = toBigInt(b);
  if (x === null || y === null || !isInteger(a) || !isInteger(b)) {
    throw new RegoError([{ code: CODES.evalBuiltin, message: 'rem: modulo on floating-point number' }]);
  }
  if (y === 0n) {
    throw new RegoError([{ code: CODES.evalBuiltin, message: 'rem: modulo by zero' }]);
  }
  return num(x % y);
}

const FNS = { plus: add, minus: subtract, mul: multiply, div: divide, rem: remainder };

for (const [name, fn] of Object.entries(FNS)) defineBuiltin(name, { fn });

// Kept for the leaf's contract: nothing in this leaf stays unimplemented.
export const stub = undefined;
void stub;
void LEAF;
