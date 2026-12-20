// L042-bits: bits.and, bits.or, bits.xor, bits.negate, bits.lsh, bits.rsh. Its row is in DESIGN.md "Leaves".
//
// OPA's topdown/bits.go over math/big.Int, so and/or/xor/negate are two's-complement operations on integers of any
// size (~x is -x-1) and rsh is arithmetic: a negative value shifts in ones and settles at -1, a non-negative one at
// 0. The operands come through builtins.BigIntOperand, which is where the edges are:
//
// - a non-number is eval_type_error `<name>: operand <pos> must be integer but got <type>` (just "integer");
// - a number goes through builtins.NumberToInt, i.e. read as a big.Float at 64 bits of precision first. So `1.0`
//   and `1e3` are the integer 1 and 1000, a fraction that the 64-bit reading rounds to an integer is that integer,
//   and an integer needing more than 64 mantissa bits is rounded to 64 bits before the operation, exactly as OPA
//   rounds it. What is still fractional after that reading is `<name>: operand <pos> must be integer number but
//   got floating-point number`;
// - a shift count is a BigIntOperand too (its type errors read as above, not "unsigned"), then a negative count is
//   `<name>: operand 2 must be an unsigned integer number but got a negative integer`, and the count reaches
//   big.Int's Lsh/Rsh as a Go uint, its low 64 bits.

import { num } from '../core/number.js';
import { operandError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isNumber } from '../core/value.js';
import { bitLen, isIntFloat, parseFloat } from './arith/bigfloat.js';

const UINT64_MASK = 2n ** 64n - 1n;

// builtins.BigIntOperand: the bigint `value` is read as, or its eval_type_error.
function intOperand(name, pos, value) {
  if (!isNumber(value)) throw operandTypeError(name, pos, value, 'integer');
  const f = parseFloat(value.text);
  if (!isIntFloat(f)) throw operandError(name, pos, 'must be integer number but got floating-point number');
  const magnitude = f.e >= 0 ? f.m << BigInt(f.e) : f.m >> BigInt(-f.e);
  return f.neg ? -magnitude : magnitude;
}

const PAIRWISE = {
  'bits.and': (a, b) => a & b,
  'bits.or': (a, b) => a | b,
  'bits.xor': (a, b) => a ^ b,
};

for (const [name, op] of Object.entries(PAIRWISE)) {
  defineBuiltin(name, { fn: ([a, b]) => num(op(intOperand(name, 1, a), intOperand(name, 2, b))) });
}

defineBuiltin('bits.negate', { fn: ([a]) => num(~intOperand('bits.negate', 1, a)) });

function shift(name, [a, b], left) {
  const value = intOperand(name, 1, a);
  const count = intOperand(name, 2, b);
  if (count < 0n) {
    throw operandError(name, 2, 'must be an unsigned integer number but got a negative integer');
  }
  const n = count & UINT64_MASK;
  if (left) return num(value === 0n ? 0n : value << n);
  // Past the value's own width an arithmetic right shift has settled; answering directly keeps a count near 2^64
  // from being materialised as a shift.
  if (n > BigInt(bitLen(value < 0n ? -value : value) + 1)) return num(value < 0n ? -1n : 0n);
  return num(value >> n);
}

defineBuiltin('bits.lsh', { fn: (args) => shift('bits.lsh', args, true) });
defineBuiltin('bits.rsh', { fn: (args) => shift('bits.rsh', args, false) });
