// L042-bits: bits.and, bits.or, bits.xor, bits.negate, bits.lsh, bits.rsh over arbitrary-precision integers. Its
// row is in DESIGN.md "Leaves".
//
// OPA reads each operand with builtins.BigIntOperand: a number of integer value (1.0 and 1e3 are integers, 7.2 is
// the eval_type_error "operand <pos> must be integer number but got floating-point number"), and a shift count
// must in addition be unsigned. The operations are Go's math/big Int ones, two's complement over unbounded
// integers, so negate(x) is -x-1 and a right shift of a negative number rounds toward negative infinity.

import { num, toBigInt } from '../core/number.js';
import { operandError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isNumber } from '../core/value.js';

// The bigint of operand `pos` of `name`, or OPA's type error for it.
function integer(name, pos, value) {
  if (!isNumber(value)) throw operandTypeError(name, pos, value, 'integer');
  const n = toBigInt(value);
  if (n === null) throw operandError(name, pos, 'must be integer number but got floating-point number');
  return n;
}

// The shift count: an integer that is not negative, kept to its low 64 bits as OPA's uint(b.Uint64()) does.
function shift(name, value) {
  const n = integer(name, 2, value);
  if (n < 0n) throw operandError(name, 2, 'must be an unsigned integer number but got a negative integer');
  return BigInt.asUintN(64, n);
}

const OPS = {
  'bits.and': (x, y) => x & y,
  'bits.or': (x, y) => x | y,
  'bits.xor': (x, y) => x ^ y,
  'bits.lsh': (x, y) => x << y,
  'bits.rsh': (x, y) => x >> y,
};

for (const [name, op] of Object.entries(OPS)) {
  const shifting = name === 'bits.lsh' || name === 'bits.rsh';
  defineBuiltin(name, {
    fn: ([a, b]) => num(op(integer(name, 1, a), shifting ? shift(name, b) : integer(name, 2, b))),
  });
}

defineBuiltin('bits.negate', { fn: ([a]) => num(~integer('bits.negate', 1, a)) });
