// L049-sets: `&`, `|`, intersection, union. Its row is in DESIGN.md "Leaves".
//
// `&` (and) and `|` (or) are set intersection and union of two sets. intersection and union take a set of
// sets and answer the elements common to every one of them, resp. present in any of them; both answer the
// empty set on an empty set of sets. Elements are the same by value (core/value.js's keyOf, through RegoSet).
// A non-set operand is the eval_type_error `<name>: operand <pos> must be set but got <type>`.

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

function setsOf(name, value) {
  operandOf(name, 1, value, 'set');
  for (const item of value.values()) {
    if (!isSet(item)) throw operandElementError(name, 1, value, item, 'set');
  }
  return value.values();
}

function intersection([value]) {
  const sets = setsOf('intersection', value);
  if (sets.length === 0) return EMPTY_SET;
  return setOf(sets[0].values().filter((v) => sets.every((s) => s.has(v))));
}

function union([value]) {
  const sets = setsOf('union', value);
  return setOf(sets.flatMap((s) => s.values()));
}

defineBuiltin('and', { fn: and });
defineBuiltin('or', { fn: or });
defineBuiltin('intersection', { fn: intersection });
defineBuiltin('union', { fn: union });
