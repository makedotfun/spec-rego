// L042-bits: bits.and, bits.or, bits.xor, bits.negate, bits.lsh, bits.rsh.
import { num, toBigInt } from '../core/number.js';
import { defineBuiltin } from '../core/registry.js';
import { operandOf, builtinError } from '../core/operands.js';

const LEAF = 'L042-bits';

function bint(name, pos, v) {
  operandOf(name, pos, v, 'number');
  const b = toBigInt(v);
  if (b === null) throw builtinError(name, `operand ${pos} must be integer`);
  return b;
}

defineBuiltin('bits.and', { fn: ([x, y]) => num(bint('bits.and', 1, x) & bint('bits.and', 2, y)) });
defineBuiltin('bits.or', { fn: ([x, y]) => num(bint('bits.or', 1, x) | bint('bits.or', 2, y)) });
defineBuiltin('bits.xor', { fn: ([x, y]) => num(bint('bits.xor', 1, x) ^ bint('bits.xor', 2, y)) });
defineBuiltin('bits.negate', { fn: ([x]) => num(~bint('bits.negate', 1, x)) });
defineBuiltin('bits.lsh', { fn: ([x, s]) => num(bint('bits.lsh', 1, x) << bint('bits.lsh', 2, s)) });
defineBuiltin('bits.rsh', { fn: ([x, s]) => num(bint('bits.rsh', 1, x) >> bint('bits.rsh', 2, s)) });
