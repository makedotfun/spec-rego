// L046-sort: sort. Its row is in DESIGN.md "Leaves".
//
// OPA's topdown/aggregates.go builtinSort answers an array or a set with its elements sorted into an array, in
// ast.Compare's total order (null < boolean < number < string < array < object < set, then within the type),
// which is core/value.js's compare() and the order a set already iterates in. Equal elements keep their
// relative order, as they do under OPA's stable sort of the array. Any other operand type is refused with
// OPA's operand type error, naming set before array as its call does.

import { operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, compare, isArray, isSet } from '../core/value.js';

function sort([a]) {
  if (!isArray(a) && !isSet(a)) throw operandTypeError('sort', 1, a, 'set', 'array');
  return arrayOf([...a].sort(compare));
}

defineBuiltin('sort', { fn: sort });
