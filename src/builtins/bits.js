// L042-bits: bits.and, bits.or, bits.xor, bits.negate, bits.lsh, bits.rsh over arbitrary-precision integers.

import { operandError, operandTypeError } from '../core/operands.js';
import { decimalOf, num } from '../core/number.js';
import { defineBuiltin } from '../core/registry.js';
import { isNumber } from '../core/value.js';

function integer(name, position, value) {
  if (!isNumber(value)) throw operandTypeError(name, position, value, 'number');
  const d = decimalOf(value);
  if (d.sign === 0) return 0n;
  const zeros = d.exp - BigInt(d.digits.length);
  if (zeros < 0n) {
    throw operandError(name, position, 'must be integer number but got floating-point number');
  }
  return BigInt(d.sign) * BigInt(d.digits) * 10n ** zeros;
}

function shiftCount(name, value) {
  if (!isNumber(value)) throw operandTypeError(name, 2, value, 'number');
  const d = decimalOf(value);
  const isIntegerValue = d.sign === 0 || d.exp >= BigInt(d.digits.length);
  if (isIntegerValue && d.sign < 0) {
    throw operandError(name, 2, 'must be an unsigned integer number but got a negative integer');
  }
  return integer(name, 2, value);
}

const binary = (name, op) => (args) => num(op(integer(name, 1, args[0]), integer(name, 2, args[1])));

defineBuiltin('bits.and', { fn: binary('bits.and', (a, b) => a & b) });
defineBuiltin('bits.or', { fn: binary('bits.or', (a, b) => a | b) });
defineBuiltin('bits.xor', { fn: binary('bits.xor', (a, b) => a ^ b) });
defineBuiltin('bits.negate', { fn: (args) => num(~integer('bits.negate', 1, args[0])) });
defineBuiltin('bits.lsh', { fn: (args) => num(integer('bits.lsh', 1, args[0]) << shiftCount('bits.lsh', args[1])) });
defineBuiltin('bits.rsh', { fn: (args) => num(integer('bits.rsh', 1, args[0]) >> shiftCount('bits.rsh', args[1])) });
