// L046-sort: sort. Its row is in DESIGN.md "Leaves".
//
// OPA's sort (topdown/builtins.go: builtinSort) answers an array of the elements of an array or a set in
// OPA's total order (ast.Compare), which core/value.js's compare already gives: by type first (null <
// boolean < number < string < array < object < set), then within the type. An array keeps every element,
// duplicates included; a set holds each value once and already iterates in compare() order
// (core/value.js), so sorting one is turning that iteration into an array. The sort is stable, so equal
// elements keep the order they came in -- of [1.0, 1] the 1.0 still stands first. Any other operand is
// refused in OPA's words, `sort: operand 1 must be one of {array, set} but got <type>`, through
// core/operands.js; whether that error stops the query or only leaves the call undefined is the
// evaluator's business (DESIGN.md "Builtin errors").
//
// The evaluator answers some builtins inside itself as a stopgap until their leaf lands
// (eval/eval/builtins.js SIMPLE_BUILTINS, as count was before L043-count). Registering the table entry
// alone would never be reached for a name the stopgap holds, so this module also retires sort from
// SIMPLE_BUILTINS -- a no-op for a name it does not hold -- and from then on the evaluator's
// builtin-table path (output argument, strict errors and all) calls the function below, which is the
// form DESIGN.md "Builtins" gives a builtin.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, compare, isArray } from '../core/value.js';
import { SIMPLE_BUILTINS } from '../eval/eval/builtins.js';

SIMPLE_BUILTINS.delete('sort');

defineBuiltin('sort', {
  fn: ([value]) => {
    const collection = operandOf('sort', 1, value, 'array', 'set');
    if (!isArray(collection)) return arrayOf(collection.values());
    return arrayOf([...collection].sort(compare));
  },
});
