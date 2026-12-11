// L049-sets: `&`, `|`, intersection, union. Its row is in DESIGN.md "Leaves".
//
// OPA's set builtins (topdown/builtins.go builtinAnd, builtinOr, builtinIntersection, builtinUnion): `and` is
// the elements of two sets that are in both, `or` the elements in either; `intersection` and `union` take a
// set of sets and fold the same two operations over it, the empty set of sets giving the empty set for both.

import { operandElementError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { EMPTY_SET, isSet, setOf } from '../core/value.js';

function and([a, b]) {
  operandOf('and', 1, a, 'set');
  operandOf('and', 2, b, 'set');
  return setOf(a.values().filter((v) => b.has(v)));
}

function or([a, b]) {
  operandOf('or', 1, a, 'set');
  operandOf('or', 2, b, 'set');
  return setOf([...a.values(), ...b.values()]);
}

function fold(name, [x], combine) {
  operandOf(name, 1, x, 'set');
  let acc = null;
  for (const s of x.values()) {
    if (!isSet(s)) throw operandElementError(name, 1, x, s, 'set');
    acc = acc === null ? s : combine([acc, s]);
  }
  return acc ?? EMPTY_SET;
}

defineBuiltin('and', { fn: and });
defineBuiltin('or', { fn: or });
defineBuiltin('intersection', { fn: (args) => fold('intersection', args, and) });
defineBuiltin('union', { fn: (args) => fold('union', args, or) });
