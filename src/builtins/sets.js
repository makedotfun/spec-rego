// L049-sets: `&`, `|`, intersection, union. Its row is in DESIGN.md "Leaves".
//
// OPA's set builtins (topdown/builtins.go: builtinAnd, builtinOr, builtinIntersection, builtinUnion) are plain set
// algebra over the values core/value.js already keys by equality: `a & b` keeps a's elements that b holds, `a | b`
// holds both sides' elements, and intersection/union fold the same over a set of sets, the empty set of sets
// giving the empty set. An element kept is the spelling of the side it came from: the left operand's for `&`, the
// first set's (in the outer set's order) for intersection, and the first side or set that holds it for `|` and
// union, as setOf's first-wins keying gives. A wrong operand type is eval_type_error in OPA's words: operand 1 (or
// 2) must be set but got <type>, and for intersection/union a non-set element is reported the same way, as operand
// 1, in the outer set's order.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { setOf } from '../core/value.js';

const intersect = (a, b) => setOf(a.values().filter((value) => b.has(value)));
const unite = (a, b) => setOf([...a.values(), ...b.values()]);

function setsOf(name, value) {
  const sets = operandOf(name, 1, value, 'set').values();
  for (const element of sets) operandOf(name, 1, element, 'set');
  return sets;
}

defineBuiltin('and', { fn: ([a, b]) => intersect(operandOf('and', 1, a, 'set'), operandOf('and', 2, b, 'set')) });
defineBuiltin('or', { fn: ([a, b]) => unite(operandOf('or', 1, a, 'set'), operandOf('or', 2, b, 'set')) });
defineBuiltin('intersection', {
  fn: ([xs]) => {
    const sets = setsOf('intersection', xs);
    return sets.length === 0 ? setOf() : sets.reduce(intersect);
  },
});
defineBuiltin('union', { fn: ([xs]) => setsOf('union', xs).reduce(unite, setOf()) });
