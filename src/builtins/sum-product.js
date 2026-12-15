// L044-sum-product: sum, product. Its row is in DESIGN.md "Leaves".
//
// OPA's topdown/aggregates.go accumulates an array or a set of numbers in two ways. When every element is an
// integer (builtins.NumberToInt: an integer literal exactly, or a fraction or exponent form of an integer
// value), the accumulation is exact on big.Ints, however large the elements or the result. Otherwise it falls
// back to a big.Float accumulator: sum starts from a zero Float, so its precision is the 64 bits
// NumberToFloat reads each element at, while product starts from big.NewFloat(1), so its precision stays 53
// bits and each multiplication rounds there. A non-number element is refused on that float path, in iteration
// order (an array's order, a set's sorted order), and any other operand type is refused outright. The empty
// array or set sums to 0 and multiplies to 1, by the exact path.

import { num, toBigInt } from '../core/number.js';
import { operandElementError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isNumber, isSet } from '../core/value.js';
import { add, fromParts, mul, parseFloat } from './arith/bigfloat.js';
import { floatText } from './arith/format.js';

// builtins.NumberToInt: an integer literal exactly, or a fraction or exponent form of an integer value; else null.
function bigInt(n) {
  if (/^-?[0-9]+$/.test(n.text)) return BigInt(n.text);
  return toBigInt(n);
}

function aggregate(name, [a]) {
  if (!isArray(a) && !isSet(a)) throw operandTypeError(name, 1, a, 'set', 'array');
  const elements = isArray(a) ? a : a.values();
  const init = name === 'sum' ? 0n : 1n;

  let exact = init;
  let allIntegers = true;
  for (const el of elements) {
    const i = isNumber(el) ? bigInt(el) : null;
    if (i === null) {
      allIntegers = false;
      break;
    }
    exact = name === 'sum' ? exact + i : exact * i;
  }
  if (allIntegers) return num(exact);

  let acc = name === 'sum' ? fromParts(0n, 0, 64) : fromParts(1n, 0, 53);
  for (const el of elements) {
    if (!isNumber(el)) throw operandElementError(name, 1, a, el, 'number');
    const f = parseFloat(el.text);
    acc = name === 'sum' ? add(acc, f) : mul(acc, f, 53);
  }
  return num(floatText(acc));
}

defineBuiltin('sum', { fn: (args) => aggregate('sum', args) });
defineBuiltin('product', { fn: (args) => aggregate('product', args) });
