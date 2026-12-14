// L042-bits: bits.and, bits.or, bits.xor, bits.negate, bits.lsh, bits.rsh over arbitrary-precision integers.
// Its row is in DESIGN.md "Leaves".
//
// OPA's bit builtins (topdown/builtins.go: builtinBitsAnd and friends) read each operand as a big integer
// (builtins.BigIntOperand) and answer the big.Int operation, so there is no fixed width and no overflow:
// bits.lsh(9223372036854775807, 1) is 18446744073709551614, and negatives are infinite two's complement, as
// JavaScript's bigint operators also reckon them (bits.negate(42) is -43, bits.and(-1, 7) is 7). An operand
// that is not a number is eval_type_error `bits.and: operand 1 must be number but got <type>`; a number that
// is not an integer (1.0 is one, 7.2 is not) is eval_type_error
// `bits.and: operand 1 must be integer number but got floating-point number`. Operands are checked left to
// right. A shift count must also be unsigned: a negative one is eval_type_error
// `bits.lsh: operand 2 must be an unsigned integer number but got a negative integer`, checked after both
// operands are known integers. bits.rsh is arithmetic: bits.rsh(-8, 2) is -2 and any count past the value's
// width answers 0 or -1 by the sign. A left shift by an astronomical count is refused with eval_builtin_error
// rather than allocating the integer OPA would attempt; no case can hold that answer either.

import { decimalOf, isInteger, num, toBigInt } from '../core/number.js';
import { builtinError, operandError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isNumber } from '../core/value.js';

// The operand as a bigint, or OPA's refusal of a non-number or a floating-point number.
function bigIntOperand(name, pos, value) {
  if (!isNumber(value)) throw operandTypeError(name, pos, value, 'number');
  const i = toBigInt(value);
  if (i !== null) return i;
  if (!isInteger(value)) throw operandError(name, pos, 'must be integer number but got floating-point number');
  // An integer past toBigInt's digit cap: still an integer, built from its decimal form.
  const d = decimalOf(value);
  return BigInt(d.sign) * BigInt(d.digits) * 10n ** (d.exp - BigInt(d.digits.length));
}

const binary = (name, op) => ([a, b]) => num(op(bigIntOperand(name, 1, a), bigIntOperand(name, 2, b)));

function shift(name, left) {
  return ([a, b]) => {
    const x = bigIntOperand(name, 1, a);
    const count = bigIntOperand(name, 2, b);
    if (count < 0n) throw operandError(name, 2, 'must be an unsigned integer number but got a negative integer');
    if (!left) {
      if (x === 0n) return num(0n);
      const width = BigInt((x < 0n ? -x : x).toString(2).length);
      if (count >= width) return num(x < 0n ? -1n : 0n);
      return num(x >> count);
    }
    if (x === 0n) return num(0n);
    if (count > 10000000n) throw builtinError(name, 'shift count too large');
    return num(x << count);
  };
}

defineBuiltin('bits.and', { fn: binary('bits.and', (a, b) => a & b) });
defineBuiltin('bits.or', { fn: binary('bits.or', (a, b) => a | b) });
defineBuiltin('bits.xor', { fn: binary('bits.xor', (a, b) => a ^ b) });
defineBuiltin('bits.negate', { fn: ([a]) => num(~bigIntOperand('bits.negate', 1, a)) });
defineBuiltin('bits.lsh', { fn: shift('bits.lsh', true) });
defineBuiltin('bits.rsh', { fn: shift('bits.rsh', false) });
