// L044-sum-product: sum, product. Its row is in DESIGN.md "Leaves".
//
// OPA's v1/topdown/aggregates.go (builtinSum, builtinProduct, exactIntAccumulate, addInt),
// copyright The OPA Authors, Apache License 2.0 (NOTICE.md). Operand 1 is an array or a set (the
// type error names {set, array}). When every element is an integer the fold is exact in big.Int;
// otherwise the elements are folded in big.Float (a non-number element names its type and stops
// the call): sum in 64 bits (the first Add) and product in 53 bits (big.NewFloat(1)'s precision).
// The empty array or set sums to 0 and multiplies to 1.

import { num, toBigInt } from '../core/number.js';
import { operandElementError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isNumber, isSet } from '../core/value.js';
import { add as fadd, fromParts, mul as fmul, parseFloat as parseFloatBig } from './arith/bigfloat.js';
import { floatText } from './arith/format.js';

const ZERO_F = { neg: false, m: 0n, e: 0, prec: 0 };
const ONE_F = fromParts(1n, 0, 53);

function itemsOf(name, value) {
  if (isArray(value)) return value;
  if (isSet(value)) return value.values();
  throw operandTypeError(name, 1, value, 'set', 'array');
}

function exactFold(items, init, op) {
  let acc = init;
  for (const item of items) {
    if (!isNumber(item)) return null;
    const i = toBigInt(item);
    if (i === null) return null;
    acc = op(acc, i);
  }
  return acc;
}

function floatFold(name, composite, items, init, op) {
  let acc = init;
  for (const item of items) {
    if (!isNumber(item)) throw operandElementError(name, 1, composite, item, 'number');
    acc = op(acc, parseFloatBig(item.text));
  }
  return num(floatText(acc));
}

function fold(name, value, initInt, intOp, initFloat, floatOp) {
  const items = itemsOf(name, value);
  const exact = exactFold(items, initInt, intOp);
  if (exact !== null) return num(exact.toString());
  return floatFold(name, value, items, initFloat, floatOp);
}

defineBuiltin('sum', {
  fn: ([value]) => fold('sum', value, 0n, (a, b) => a + b, ZERO_F, (a, b) => fadd(a, b)),
});
defineBuiltin('product', {
  fn: ([value]) => fold('product', value, 1n, (a, b) => a * b, ONE_F, (a, b) => fmul(a, b, 53)),
});
