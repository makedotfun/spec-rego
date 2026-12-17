// L042-bits: bits.and, bits.or, bits.xor, bits.negate, bits.lsh, bits.rsh over arbitrary-precision
// integers. Its row is in DESIGN.md "Leaves".
//
// OPA's v1/topdown/bits.go (bitsOr, bitsAnd, bitsXOr, bitsNegate, bitsShiftLeft, bitsShiftRight),
// copyright The OPA Authors, Apache License 2.0 (NOTICE.md). Operands are integers of any size
// (BigIntOperand). Bitwise operations follow infinite two's complement of big.Int (and of
// JavaScript bigint); a shift count must not be negative and is read as big.Int.Uint64, its low
// 64 bits. lsh and rsh shift left and arithmetic-shift right.

import { num, toBigInt } from '../core/number.js';
import { operandError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isNumber } from '../core/value.js';

function intOperand(name, pos, value) {
  if (!isNumber(value)) throw operandTypeError(name, pos, value, 'integer');
  const i = toBigInt(value);
  if (i === null) throw operandError(name, pos, 'must be integer number but got floating-point number');
  return i;
}

function binary(name, op) {
  return {
    fn: ([a, b]) => {
      const x = intOperand(name, 1, a);
      const y = intOperand(name, 2, b);
      return num(op(x, y).toString());
    },
  };
}

function shift(name, left) {
  return {
    fn: ([a, b]) => {
      const x = intOperand(name, 1, a);
      const y = intOperand(name, 2, b);
      if (y < 0n) throw operandError(name, 2, 'must be an unsigned integer number but got a negative integer');
      const count = BigInt.asUintN(64, y);
      return num((left ? x << count : x >> count).toString());
    },
  };
}

defineBuiltin('bits.and', binary('bits.and', (x, y) => x & y));
defineBuiltin('bits.or', binary('bits.or', (x, y) => x | y));
defineBuiltin('bits.xor', binary('bits.xor', (x, y) => x ^ y));
defineBuiltin('bits.negate', {
  fn: ([a]) => {
    const x = intOperand('bits.negate', 1, a);
    return num((~x).toString());
  },
});
defineBuiltin('bits.lsh', shift('bits.lsh', true));
defineBuiltin('bits.rsh', shift('bits.rsh', false));
