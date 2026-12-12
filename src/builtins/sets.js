// L049-sets: `&`, `|`, intersection, union.
import { defineBuiltin } from '../core/registry.js';
import { operandOf, operandElementError } from '../core/operands.js';
import { RegoSet, setOf } from '../core/value.js';

function setOperand(name, pos, value) {
  operandOf(name, pos, value, 'set');
  return value;
}

function setsOperand(name, value) {
  setOperand(name, 1, value);
  for (const el of value.values()) {
    if (!(el instanceof RegoSet)) throw operandElementError(name, 1, value, el, 'set');
  }
  return value.values();
}

defineBuiltin('and', {
  fn: ([a, b]) => {
    setOperand('and', 1, a);
    setOperand('and', 2, b);
    const [small, big] = a.size <= b.size ? [a, b] : [b, a];
    return setOf(small.values().filter((v) => big.has(v)));
  },
});

defineBuiltin('or', {
  fn: ([a, b]) => {
    setOperand('or', 1, a);
    setOperand('or', 2, b);
    return setOf([...a.values(), ...b.values()]);
  },
});

defineBuiltin('intersection', {
  fn: ([value]) => {
    const sets = setsOperand('intersection', value);
    if (sets.length === 0) return setOf();
    const [first, ...rest] = sets;
    return setOf(first.values().filter((v) => rest.every((s) => s.has(v))));
  },
});

defineBuiltin('union', {
  fn: ([value]) => {
    const sets = setsOperand('union', value);
    return setOf(sets.flatMap((s) => s.values()));
  },
});
