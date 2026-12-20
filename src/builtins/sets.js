// L049-sets: `&`, `|`, intersection, union. Its row is in DESIGN.md "Leaves".
//
// OPA's set builtins (topdown/builtins.go: builtinAnd, builtinOr, builtinIntersection, builtinUnion) work on
// RegoSets by value equality: `&` keeps the elements of the first set that the second also holds, `|` holds
// every element of either, intersection takes the elements common to every set in a set of sets (the empty
// set of sets gives the empty set), and union takes every element of any of them. core/value.js's RegoSet
// already keys elements by value (has/setOf), so each builtin is a filter or a fold over values().

import { operandElementError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { EMPTY_SET, isSet, setOf } from '../core/value.js';

function setOperand(name, pos, value) {
  return operandOf(name, pos, value, 'set');
}

function setsOperand(name, value) {
  const outer = setOperand(name, 1, value);
  for (const inner of outer.values()) {
    if (!isSet(inner)) throw operandElementError(name, 1, outer, inner, 'set');
  }
  return outer;
}

function intersectPair(a, b) {
  const [small, big] = a.size <= b.size ? [a, b] : [b, a];
  return setOf(small.values().filter((v) => big.has(v)));
}

function unionPair(a, b) {
  return setOf([...a.values(), ...b.values()]);
}

defineBuiltin('and', {
  fn: ([a, b]) => intersectPair(setOperand('and', 1, a), setOperand('and', 2, b)),
});
defineBuiltin('or', {
  fn: ([a, b]) => unionPair(setOperand('or', 1, a), setOperand('or', 2, b)),
});
defineBuiltin('intersection', {
  fn: ([sets]) => {
    const outer = setsOperand('intersection', sets);
    let result = null;
    for (const inner of outer.values()) {
      result = result === null ? inner : intersectPair(result, inner);
      if (result.size === 0) break;
    }
    return result ?? EMPTY_SET;
  },
});
defineBuiltin('union', {
  fn: ([sets]) => {
    const outer = setsOperand('union', sets);
    const all = [];
    for (const inner of outer.values()) all.push(...inner.values());
    return setOf(all);
  },
});
