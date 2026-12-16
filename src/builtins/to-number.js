// L041-to-number: to_number, format_int.
import { num, isNumberText, toBigInt } from '../core/number.js';
import { defineBuiltin } from '../core/registry.js';
import { operandOf, builtinError } from '../core/operands.js';
import { isString, isBoolean, isNumber } from '../core/value.js';

const LEAF = 'L041-to-number';

function toNumber([x]) {
  if (isNumber(x)) return x;
  if (isBoolean(x)) return num(x ? 1 : 0);
  if (isString(x)) {
    if (isNumberText(x)) return num(x);
    throw builtinError('to_number', `invalid input string: ${JSON.stringify(x)}`);
  }
  throw operandOf('to_number', 1, x, 'string', 'boolean', 'number');
}

function formatInt([n, base]) {
  operandOf('format_int', 1, n, 'number');
  operandOf('format_int', 2, base, 'number');
  const b = toBigInt(base);
  if (b === null || b < 2n || b > 36n) {
    throw builtinError('format_int', 'base must be between 2 and 36');
  }
  const val = toBigInt(n);
  if (val === null) throw builtinError('format_int', 'operand 1 must be integer');
  return val.toString(Number(b));
}

defineBuiltin('to_number', { fn: toNumber });
defineBuiltin('format_int', { fn: formatInt });
