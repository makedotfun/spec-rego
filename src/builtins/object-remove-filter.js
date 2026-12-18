// L051: select whole entries by top-level Rego key, including composite keys.
import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, objectOf, setOf } from '../core/value.js';

function selectEntries([source, selector], { name }) {
  operandOf(name, 1, source, 'object');
  operandOf(name, 2, selector, 'object', 'set', 'array');

  // Objects and sets already index by value. Arrays supply elements, not indices.
  const keys = isArray(selector) ? setOf(selector) : selector;
  const keepMatches = name === 'object.filter';
  return objectOf(source.entries().filter(([key]) => keys.has(key) === keepMatches));
}

defineBuiltin('object.remove', { fn: selectEntries });
defineBuiltin('object.filter', { fn: selectEntries });
