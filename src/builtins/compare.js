// L015-compare: `==`, `!=`, `<`, `<=`, `>`, `>=` over OPA's total order. Its row is in DESIGN.md "Leaves". Each
// builtin is a value function of two arguments of any type: it answers compare()'s verdict on them — `==` when
// compare() says 0, `!=` when it says anything else, the order builtins by its sign. No operand can be the wrong
// type (the declaration is (any, any) for all six), and a comparison never leaves a call undefined: it always
// answers true or false, whatever the values are.

import { compare } from '../core/value.js';
import { defineBuiltin } from '../core/registry.js';

/** The value function of a comparison: `test` reads compare()'s -1, 0 or 1. */
const compareWith = (test) => (args) => test(compare(args[0], args[1]));

defineBuiltin('equal', { fn: compareWith((c) => c === 0) });
defineBuiltin('neq', { fn: compareWith((c) => c !== 0) });
defineBuiltin('lt', { fn: compareWith((c) => c < 0) });
defineBuiltin('lte', { fn: compareWith((c) => c <= 0) });
defineBuiltin('gt', { fn: compareWith((c) => c > 0) });
defineBuiltin('gte', { fn: compareWith((c) => c >= 0) });
