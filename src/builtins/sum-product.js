// L044-sum-product: sum, product. Its row is in DESIGN.md "Leaves".
//
// OPA's aggregates (topdown/aggregates.go) pick one representation for the whole collection: when every
// element is an integer the fold is exact big.Int arithmetic; one non-integer sends the whole collection
// through big.Float from the start, sum accumulating at 64 bits and product at 53 (big.NewFloat(1)'s
// precision), each element read at 64 bits and the result formatted once at the end. Iteration is the
// collection's own order (an array's order, a set's sorted order).

import { num, toBigInt } from '../core/number.js';
import { operandElementError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isNumber, isSet } from '../core/value.js';
import { add as fadd, mul as fmul, parseFloat } from './arith/bigfloat.js';
import { floatText } from './arith/format.js';

function aggregate(name, [collection]) {
  if (!isArray(collection) && !isSet(collection)) {
    throw operandTypeError(name, 1, collection, 'set', 'array');
  }
  const elements = [...collection];
  for (const element of elements) {
    if (!isNumber(element)) throw operandElementError(name, 1, collection, element, 'number');
  }
  const integers = elements.map((element) => toBigInt(element));
  if (integers.every((n) => n !== null)) {
    let acc = name === 'sum' ? 0n : 1n;
    for (const n of integers) acc = name === 'sum' ? acc + n : acc * n;
    return num(acc);
  }
  let acc = name === 'sum'
    ? { neg: false, m: 0n, e: 0, prec: 64 }
    : { neg: false, m: 1n, e: 0, prec: 53 };
  for (const element of elements) {
    const f = parseFloat(element.text);
    acc = name === 'sum' ? fadd(acc, f) : fmul(acc, f, 53);
  }
  return num(floatText(acc));
}

for (const name of ['sum', 'product']) {
  defineBuiltin(name, { fn: (args) => aggregate(name, args) });
}
