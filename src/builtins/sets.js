// L049-sets: `&`, `|`, intersection, union. Its row is in DESIGN.md "Leaves".
//
// OPA's `&` and `|` are set intersection and union. intersection and union fold those operations over a set
// of sets, answering the empty set for an empty set of sets.

import { operandElementError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isSet, setOf } from '../core/value.js';

function setsOf(name, value) {
  operandOf(name, 1, value, 'set');
  for (const item of value.values()) {
    if (!isSet(item)) throw operandElementError(name, 1, value, item, 'set');
  }
  return value.values();
}

defineBuiltin('and', {
  fn: ([left, right]) => {
    operandOf('and', 1, left, 'set');
    operandOf('and', 2, right, 'set');
    return setOf(left.values().filter((value) => right.has(value)));
  },
});

defineBuiltin('or', {
  fn: ([left, right]) => {
    operandOf('or', 1, left, 'set');
    operandOf('or', 2, right, 'set');
    return setOf([...left.values(), ...right.values()]);
  },
});

defineBuiltin('intersection', {
  fn: ([value]) => {
    const sets = setsOf('intersection', value);
    if (sets.length === 0) return setOf();
    return setOf(sets[0].values().filter((item) => sets.every((set) => set.has(item))));
  },
});

defineBuiltin('union', {
  fn: ([value]) => setOf(setsOf('union', value).flatMap((set) => set.values())),
});
