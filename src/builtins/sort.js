// L046-sort: sort. Its row is in DESIGN.md "Leaves".
//
// OPA's v1/topdown/aggregates.go (builtinSort) and v1/ast/term.go (Array.Sorted): an array or a set (the type
// error names {set, array}) becomes an array of its values in compare() order (ast.TermValueCompare). Open Policy
// Agent is copyright The OPA Authors, Apache License 2.0 (NOTICE.md).

import { operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, compare, isArray, isSet } from '../core/value.js';

function sorted([value]) {
  if (isArray(value)) {
    if (value.length <= 1) return value;
    return arrayOf([...value].sort(compare));
  }
  if (isSet(value)) return arrayOf(value.values());
  throw operandTypeError('sort', 1, value, 'set', 'array');
}

defineBuiltin('sort', { fn: sorted });
