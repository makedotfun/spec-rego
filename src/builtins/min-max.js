// L045-min-max: max and min, over an array or a set. OPA's builtinMax and builtinMin walk the
// operand once and keep the element nothing else beats in ast.Compare order, core/value.js's
// compare() here; an element that merely ties the one kept does not replace it, so of equal
// spellings (1.0 before 1) the first stands. An empty array or set is undefined, not an error:
// the builtin returns no value and the expression does not hold. Any other operand is the type
// error OPA raises, named for the builtin that was called.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { compare } from '../core/value.js';

function extreme(name, sign) {
  return {
    fn: ([value]) => {
      let best;
      for (const item of operandOf(name, 1, value, 'array', 'set')) {
        if (best === undefined || compare(item, best) * sign > 0) best = item;
      }
      return best;
    },
  };
}

defineBuiltin('max', extreme('max', 1));
defineBuiltin('min', extreme('min', -1));
