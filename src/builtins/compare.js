// L015-compare: `==`, `!=`, `<`, `<=`, `>`, `>=` over OPA's total order.
//
// The catalogue declares all six as `(any, any) => boolean`: every pair of
// Rego values is comparable, so none of them ever raises a builtin error.
// The order itself is the shared core's `compare` (DESIGN.md "Values"):
// null < boolean < number < string < array < object < set, then within a
// type by value, with numbers compared by exact value (so `1 == 1.0` and
// big integers keep every digit). Each builtin is one reading of the sign
// of that single comparison, which keeps the six consistent with each
// other and with the order objects and sets iterate in.

import { defineBuiltin } from '../core/registry.js';
import { compare } from '../core/value.js';

// Each predicate reads the sign of `compare(a, b)`: -1 when `a` sorts
// first, 0 when the values are equal, 1 when `b` sorts first. The
// evaluation core handles an output argument (`lt(a, b, out)`) by matching
// this boolean against it, so the builtin itself always takes the pair.
const PREDICATES = [
  ['equal', (sign) => sign === 0],
  ['neq', (sign) => sign !== 0],
  ['lt', (sign) => sign < 0],
  ['lte', (sign) => sign <= 0],
  ['gt', (sign) => sign > 0],
  ['gte', (sign) => sign >= 0],
];

for (const [name, accepts] of PREDICATES) {
  defineBuiltin(name, {
    fn: ([a, b]) => accepts(compare(a, b)),
  });
}
