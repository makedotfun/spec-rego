// L048-array-reverse-flatten: array.reverse, array.flatten. Its row is in DESIGN.md "Leaves".
//
// OPA's v1/topdown/array.go (builtinArrayReverse, builtinArrayFlatten); Open Policy Agent is copyright The OPA
// Authors, Apache License 2.0 (NOTICE.md). array.flatten expands one level of nested arrays and leaves deeper
// nesting as it is; an array with no nested array is returned whole.

import { operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray } from '../core/value.js';

const EMPTY_ARRAY = arrayOf([]);

function reverseArray([arr]) {
  if (!isArray(arr)) throw operandTypeError('array.reverse', 1, arr, 'array');
  if (arr.length === 0) return EMPTY_ARRAY;
  if (arr.length === 1) return arr;
  return arrayOf([...arr].reverse());
}

function flattenArray([arr]) {
  if (!isArray(arr)) throw operandTypeError('array.flatten', 1, arr, 'array');
  let nested = false;
  const out = [];
  for (const item of arr) {
    if (isArray(item)) {
      nested = true;
      out.push(...item);
    } else out.push(item);
  }
  return nested ? arrayOf(out) : arr;
}

defineBuiltin('array.reverse', { fn: reverseArray });
defineBuiltin('array.flatten', { fn: flattenArray });
