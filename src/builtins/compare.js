// L015-compare: `==`, `!=`, `<`, `<=`, `>`, `>=` over OPA's total order
// (DESIGN.md "Builtins" and "Values"). Each is a `{fn}` builtin: it takes
// two values of any type and returns a boolean. The order is the seed core's
// compare() (OPA ast.Compare): by type first (null < boolean < number <
// string < array < object < set), then within the type; numbers by
// compareNumbers (exact, arbitrary precision), strings by code point, arrays
// element by element then by length, objects pair by pair over sorted keys,
// sets in compare() order. A comparison never throws an operand error: any
// two values compare, and `==` between values of different types is false.
// `==` does not bind: an unbound variable among the arguments leaves the
// call undefined (the evaluator's evalArgs yields no pair for it), exactly
// as OPA's `==` does. Returning `false` is a value, not undefined: a body
// literal holding it does not hold, and a query of one such expression
// captures the `false` row (L001-api's capture rewrite).

import { compare } from '../core/value.js';
import { defineBuiltin } from '../core/registry.js';

defineBuiltin('equal', { fn: ([a, b]) => compare(a, b) === 0 });
defineBuiltin('neq', { fn: ([a, b]) => compare(a, b) !== 0 });
defineBuiltin('lt', { fn: ([a, b]) => compare(a, b) < 0 });
defineBuiltin('lte', { fn: ([a, b]) => compare(a, b) <= 0 });
defineBuiltin('gt', { fn: ([a, b]) => compare(a, b) > 0 });
defineBuiltin('gte', { fn: ([a, b]) => compare(a, b) >= 0 });
