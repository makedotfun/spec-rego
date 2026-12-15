// L042-bits: bits.and, bits.or, bits.xor, bits.negate, bits.lsh, bits.rsh over arbitrary-precision
// integers. Its row is in DESIGN.md "Leaves".
//
// OPA's bits builtins work on Go big.Int values: two's-complement semantics at unbounded width, so
// bits.negate(42) is -43 and a shift never overflows or loses precision, however wide the operand.
// Every operand must be an integer number (1.0 and 1e3 are integers; 7.2 is a floating-point number
// and refused in those words), and a shift count must additionally be unsigned. Wrong operand types
// are the core operand type error under the builtin's own name; whether an error stops the query or
// only leaves the call undefined is the evaluator's business.

import { isInteger, num, toBigInt } from '../core/number.js';
import { operandError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isNumber, typeName } from '../core/value.js';

/** Operand `pos` of `name` as a bigint, refusing a non-number and a floating-point number in OPA's words. */
function integer(name, pos, value) {
  if (!isNumber(value)) throw operandError(name, pos, `must be integer number but got ${typeName(value)}`);
  if (!isInteger(value)) throw operandError(name, pos, 'must be integer number but got floating-point number');
  const n = toBigInt(value);
  if (n === null) throw operandError(name, pos, 'must be integer number but got integer number out of range');
  return n;
}

/** The shift count of `name`: an unsigned integer, refused in OPA's words when negative or not an integer. */
function shiftCount(name, value) {
  if (!isNumber(value)) throw operandError(name, 2, `must be an unsigned integer number but got ${typeName(value)}`);
  if (!isInteger(value)) throw operandError(name, 2, 'must be an unsigned integer number but got floating-point number');
  const n = toBigInt(value);
  if (n === null) throw operandError(name, 2, 'must be an unsigned integer number but got integer number out of range');
  if (n < 0n) throw operandError(name, 2, 'must be an unsigned integer number but got a negative integer');
  return n;
}

const binary = (name, op) => (args) => num(op(integer(name, 1, args[0]), integer(name, 2, args[1])));

function shiftLeft(args) {
  const a = integer('bits.lsh', 1, args[0]);
  const n = shiftCount('bits.lsh', args[1]);
  if (a === 0n) return num(0n);
  return num(a << n);
}

function shiftRight(args) {
  const a = integer('bits.rsh', 1, args[0]);
  const n = shiftCount('bits.rsh', args[1]);
  // Past the operand's width the result is settled by its sign alone (arithmetic shift).
  const width = BigInt((a < 0n ? -a : a).toString(2).length);
  if (n > width) return num(a < 0n ? -1n : 0n);
  return num(a >> n);
}

defineBuiltin('bits.and', { fn: binary('bits.and', (a, b) => a & b) });
defineBuiltin('bits.or', { fn: binary('bits.or', (a, b) => a | b) });
defineBuiltin('bits.xor', { fn: binary('bits.xor', (a, b) => a ^ b) });
defineBuiltin('bits.negate', { fn: (args) => num(~integer('bits.negate', 1, args[0])) });
defineBuiltin('bits.lsh', { fn: shiftLeft });
defineBuiltin('bits.rsh', { fn: shiftRight });
