// L048: reverse array order or remove exactly one level of array nesting.
import { operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray } from '../core/value.js';

function expectArray(name, value) {
  if (!isArray(value)) throw operandTypeError(name, 1, value, 'array');
  return value;
}

function reverse([value]) {
  const input = expectArray('array.reverse', value);
  return arrayOf(input.toReversed());
}

function flatten([value]) {
  const input = expectArray('array.flatten', value);
  return arrayOf(input.flat(1));
}

defineBuiltin('array.reverse', { fn: reverse });
defineBuiltin('array.flatten', { fn: flatten });
