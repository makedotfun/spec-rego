// L045-min-max: max, min over arrays and sets. Its row is in DESIGN.md "Leaves".
//
// OPA's v1/topdown/aggregates.go (builtinMax, builtinMin) over ast.TermValueCompare, this program's compare();
// Open Policy Agent is copyright The OPA Authors, Apache License 2.0 (NOTICE.md). Operand 1 is an array or a set
// (the type error names {set, array}); an empty collection makes the call undefined. On an array the scan keeps
// the later of two equal values, as OPA's `<= 0` / `>= 0` loop does.

import { operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { compare, isArray, isSet } from '../core/value.js';

function compareExtreme(name, value, sign) {
  if (isArray(value)) {
    if (value.length === 0) return undefined;
    let best = value[0];
    for (let i = 1; i < value.length; i += 1) {
      if (compare(best, value[i]) * sign <= 0) best = value[i];
    }
    return best;
  }
  if (isSet(value)) {
    if (value.size === 0) return undefined;
    const sorted = value.values();
    return sign > 0 ? sorted[sorted.length - 1] : sorted[0];
  }
  throw operandTypeError(name, 1, value, 'set', 'array');
}

defineBuiltin('max', { fn: ([value]) => compareExtreme('max', value, 1) });
defineBuiltin('min', { fn: ([value]) => compareExtreme('min', value, -1) });
