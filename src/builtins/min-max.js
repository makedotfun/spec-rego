// L045-min-max: max, min over arrays and sets. Its row is in DESIGN.md "Leaves".
//
// OPA's max and min (topdown/builtins.go: builtinMax, builtinMin) take an array or a set and answer its greatest
// or least element in OPA's total order of values (ast.Compare), which is core/value.js compare(). An empty
// array or set is undefined, not an error. The scan keeps the first element that attains the extreme, so of
// values that compare equal (3.5 and 3.50) the first spelling stands. Any other operand is the eval_type_error
// naming the two kinds it takes.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { compare, isArray } from '../core/value.js';

function extreme(name, [value]) {
  operandOf(name, 1, value, 'array', 'set');
  const items = isArray(value) ? value : value.values();
  let best;
  for (const item of items) {
    if (best === undefined) best = item;
    else {
      const order = compare(item, best);
      if (name === 'max' ? order > 0 : order < 0) best = item;
    }
  }
  return best;
}

defineBuiltin('max', { fn: (args) => extreme('max', args) });
defineBuiltin('min', { fn: (args) => extreme('min', args) });
