// L042-bits: bits.and, bits.or, bits.xor, bits.negate, bits.lsh, bits.rsh over arbitrary-precision integers.
// Its row is in DESIGN.md "Leaves".
//
// Each operand must be an integer-valued number, read exactly as a bigint. OPA's refusals: a non-number is
// `<name>: operand <pos> must be integer but got <type>`, a fractional number is `<name>: operand <pos> must
// be integer number but got floating-point number`, and a negative shift count is `<name>: operand 2 must be
// an unsigned integer number but got a negative integer`. Shifts are arithmetic: rsh of a negative number
// rounds toward negative infinity, as Go's big.Int does.

import { operandError } from '../core/operands.js';
import { isInteger, num, toBigInt } from '../core/number.js';
import { defineBuiltin } from '../core/registry.js';
import { isNumber, typeName } from '../core/value.js';

function integer(name, pos, value) {
  if (!isNumber(value)) throw operandError(name, pos, `must be integer but got ${typeName(value)}`);
  if (!isInteger(value)) {
    throw operandError(name, pos, 'must be integer number but got floating-point number');
  }
  return toBigInt(value);
}

function shiftCount(name, value) {
  const n = integer(name, 2, value);
  if (n < 0n) {
    throw operandError(name, 2, 'must be an unsigned integer number but got a negative integer');
  }
  return n;
}

function binary(name, [a, b], op) {
  return num(op(integer(name, 1, a), integer(name, 2, b)));
}

function shift(name, [a, b], left) {
  const value = integer(name, 1, a);
  const count = shiftCount(name, b);
  if (value === 0n) return num(0);
  if (!left && count > BigInt(value.toString(2).length + 1)) return num(value < 0n ? -1 : 0);
  return num(left ? value << count : value >> count);
}

defineBuiltin('bits.and', { fn: (args) => binary('bits.and', args, (a, b) => a & b) });
defineBuiltin('bits.or', { fn: (args) => binary('bits.or', args, (a, b) => a | b) });
defineBuiltin('bits.xor', { fn: (args) => binary('bits.xor', args, (a, b) => a ^ b) });
defineBuiltin('bits.negate', { fn: ([a]) => num(~integer('bits.negate', 1, a)) });
defineBuiltin('bits.lsh', { fn: (args) => shift('bits.lsh', args, true) });
defineBuiltin('bits.rsh', { fn: (args) => shift('bits.rsh', args, false) });
