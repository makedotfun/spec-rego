// L044-sum-product: sum, product. Its row is in DESIGN.md "Leaves".
//
// OPA's sum and product (topdown/builtins.go: builtinSum, builtinProduct) fold an array or a set of numbers,
// starting from 0 and 1, so sum([]) is 0 and product([]) is 1. The fold is over arbitrary-precision numbers:
// sum([18446744073709551617, 1]) is 18446744073709551618 exactly, and sum([0.1, 0.2]) is 0.3, so the elements
// are added and multiplied as exact decimals here (a signed bigint coefficient and a decimal scale), never as
// doubles. A set folds in its sorted order, as OPA iterates it; the exact result does not depend on the order,
// but which bad element is refused first does. Any other operand is eval_type_error
// `sum: operand 1 must be one of {array, set} but got <type>`, and a non-number element is eval_type_error
// `sum: operand 1 must be array of numbers but got array containing <type>` (set likewise), the first such
// element in iteration order.

import { decimalOf, num } from '../core/number.js';
import { operandElementError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isNumber, isSet } from '../core/value.js';

// A number as {coeff, scale}: value = coeff x 10^-scale, coeff a signed bigint.
function scaledOf(n) {
  const d = decimalOf(n);
  if (d.sign === 0) return { coeff: 0n, scale: 0n };
  return { coeff: BigInt(d.sign) * BigInt(d.digits), scale: BigInt(d.digits.length) - d.exp };
}

// The RegoNumber of a scaled value, in plain decimal with no trailing zeros in the fraction.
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

function aggregate(name, init, combine) {
  return ([value]) => {
    if (!isArray(value) && !isSet(value)) throw operandTypeError(name, 1, value, 'array', 'set');
    let acc = init;
    for (const element of value) {
      if (!isNumber(element)) throw operandElementError(name, 1, value, element, 'number');
      acc = combine(acc, scaledOf(element));
    }
    return numberOfScaled(acc);
  };
}

const addScaled = (a, b) => {
  const scale = a.scale > b.scale ? a.scale : b.scale;
  return { coeff: a.coeff * 10n ** (scale - a.scale) + b.coeff * 10n ** (scale - b.scale), scale };
};
const mulScaled = (a, b) => ({ coeff: a.coeff * b.coeff, scale: a.scale + b.scale });

defineBuiltin('sum', { fn: aggregate('sum', { coeff: 0n, scale: 0n }, addScaled) });
defineBuiltin('product', { fn: aggregate('product', { coeff: 1n, scale: 0n }, mulScaled) });
