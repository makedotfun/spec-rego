// L049-sets: `&`, `|`, intersection, union. Semantics are OPA v1.23.0's: `a & b` is the set of
// elements in both sets, `a | b` the set of elements in either; intersection(xs) folds `&` over a
// set of sets (the empty set of sets gives the empty set, as OPA's builtin does), union(xs) folds
// `|` the same way. Elements match by value (keyOf), so composite elements work. A non-set operand
// (or a non-set element of xs) is the operand type error in OPA's words; whether it stops the query
// or leaves the call undefined is the evaluator's business.

import { operandElementError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isSet, setOf } from '../core/value.js';

function intersect(a, b) {
  return setOf([...a].filter((x) => b.has(x)));
}

function unite(a, b) {
  return setOf([...a, ...b]);
}

function and([a, b]) {
  operandOf('and', 1, a, 'set');
  operandOf('and', 2, b, 'set');
  return intersect(a, b);
}

function or([a, b]) {
  operandOf('or', 1, a, 'set');
  operandOf('or', 2, b, 'set');
  return unite(a, b);
}

function fold(name, xs, combine) {
  operandOf(name, 1, xs, 'set');
  let result = null;
  for (const x of xs) {
    if (!isSet(x)) throw operandElementError(name, 1, xs, x, 'set');
    result = result === null ? x : combine(result, x);
  }
  return result ?? setOf();
}

defineBuiltin('and', { fn: and });
defineBuiltin('or', { fn: or });
defineBuiltin('intersection', { fn: ([xs]) => fold('intersection', xs, intersect) });
defineBuiltin('union', { fn: ([xs]) => fold('union', xs, unite) });
