// L042. OPA v1.23.0 v1/topdown/bits.go and builtins.BigIntOperand.
// Copyright 2020 The OPA Authors. Apache-2.0, see NOTICE.md.
import { MAX_INTEGER_DIGITS, num, toBigInt } from '../core/number.js';
import { builtinError, operandError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isNumber } from '../core/value.js';

function integer(name, pos, value) {
  if (!isNumber(value)) throw operandTypeError(name, pos, value, 'integer');
  const n = toBigInt(value);
  if (n === null) throw operandError(name, pos, 'must be integer number but got floating-point number');
  return n;
}

function shift(name, value, count) {
  if (count < 0n) throw operandError(name, 2, 'must be an unsigned integer number but got a negative integer');
  const n = BigInt.asUintN(64, count);
  if (name === 'bits.rsh') return value >> n;
  if (value === 0n) return 0n;
  // Bound the allocation before attempting an unrepresentable left shift.
  if (n > BigInt(Math.ceil(MAX_INTEGER_DIGITS * Math.LOG2E * Math.LN10))) {
    throw builtinError(name, 'integer result out of range');
  }
  return value << n;
}

function evaluate(name, [left, right]) {
  const a = integer(name, 1, left);
  if (name === 'bits.negate') return num(~a);
  const b = integer(name, 2, right);
  if (name === 'bits.or') return num(a | b);
  if (name === 'bits.and') return num(a & b);
  if (name === 'bits.xor') return num(a ^ b);
  return num(shift(name, a, b));
}

for (const name of ['bits.and', 'bits.or', 'bits.xor', 'bits.negate', 'bits.lsh', 'bits.rsh']) {
  defineBuiltin(name, { fn: (args) => evaluate(name, args) });
}
