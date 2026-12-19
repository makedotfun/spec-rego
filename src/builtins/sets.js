// L049-sets: `&`, `|`, intersection, union. Its row is in DESIGN.md "Leaves".
// OPA semantics: & / | are set intersection/union of two sets; intersection/union fold a set of sets,
// with the empty set of sets giving the empty set. Wrong operand types are eval_type_error.

import { operandElementError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { EMPTY_SET, isSet, setOf } from '../core/value.js';

function both(name, [a, b], keep) {
  operandOf(name, 1, a, 'set');
  operandOf(name, 2, b, 'set');
  return setOf([...a.values()].filter((v) => keep(b.has(v))));
}
function fold(name, [collection], isUnion) {
  operandOf(name, 1, collection, 'set');
  const sets = collection.values();
  for (const s of sets) if (!isSet(s)) throw operandElementError(name, 1, collection, s, 'set');
  if (sets.length === 0) return EMPTY_SET;
  if (isUnion) return setOf(sets.flatMap((s) => s.values()));
  const [first, ...rest] = sets;
  return setOf(first.values().filter((v) => rest.every((s) => s.has(v))));
}
defineBuiltin('and', { fn: (args) => both('and', args, (inB) => inB) });
defineBuiltin('or', { fn: ([a, b]) => { operandOf('or', 1, a, 'set'); operandOf('or', 2, b, 'set'); return setOf([...a.values(), ...b.values()]); } });
defineBuiltin('intersection', { fn: (args) => fold('intersection', args, false) });
defineBuiltin('union', { fn: (args) => fold('union', args, true) });
