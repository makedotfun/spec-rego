// L049-sets: `&` (and), `|` (or), intersection and union (OPA v1.23.0).
//
// Element identity is by value, as everywhere in this design: a set's has()
// and setOf() already compare by the canonical key, so 1, 1.0 and 1e0 are one
// element and composite elements match structurally. Results are new sets;
// the operands are never mutated. Which spelling of an equal element stands
// follows setOf(): the first one offered, so `&` and intersection keep the
// leftmost set's spelling and `|` and union keep the earliest set's.

import { defineBuiltin } from '../core/registry.js';
import { isSet, setOf } from '../core/value.js';
import { operandElementError, operandOf } from '../core/operands.js';

// The two set operands of `&` / `|`, checked left to right.
function setPair(name, left, right) {
  operandOf(name, 1, left, 'set');
  operandOf(name, 2, right, 'set');
  return [left, right];
}

function intersectPair(left, right) {
  // The left side's elements that the right also holds, so the left
  // spelling of an equal element (1.0 against 1) is the one that stands.
  return setOf(left.values().filter((value) => right.has(value)));
}

function unionPair(left, right) {
  return setOf([...left.values(), ...right.values()]);
}

// The member sets of intersection / union: the operand must be a set, and
// every element of it a set. Elements are visited in compare() order (the
// order values() yields), and every element is checked even when an
// intersection is already empty, as OPA's iteration does: a non-set element
// anywhere is an operand element error, never silently skipped.
function memberSets(name, sets) {
  operandOf(name, 1, sets, 'set');
  const members = [];
  for (const member of sets.values()) {
    if (!isSet(member)) {
      throw operandElementError(name, 1, sets, member, 'set');
    }
    members.push(member);
  }
  return members;
}

defineBuiltin('and', {
  fn: ([left, right]) => {
    const [a, b] = setPair('and', left, right);
    return intersectPair(a, b);
  },
});

defineBuiltin('or', {
  fn: ([left, right]) => {
    const [a, b] = setPair('or', left, right);
    return unionPair(a, b);
  },
});

defineBuiltin('intersection', {
  fn: ([sets]) => {
    const members = memberSets('intersection', sets);
    // The intersection of no sets is the empty set (OPA), not a universe.
    let result = members.length === 0 ? setOf() : members[0];
    for (let i = 1; i < members.length; i += 1) {
      result = intersectPair(result, members[i]);
    }
    // A single member set is copied, so the result is never the operand
    // itself; intersectPair already builds a fresh set for two or more.
    return members.length === 1 ? setOf(result.values()) : result;
  },
});

defineBuiltin('union', {
  fn: ([sets]) => {
    const members = memberSets('union', sets);
    // The union of no sets is the empty set.
    const elements = [];
    for (const member of members) {
      elements.push(...member.values());
    }
    return setOf(elements);
  },
});
