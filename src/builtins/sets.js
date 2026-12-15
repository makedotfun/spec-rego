// L049-sets: `&`, `|`, intersection, union. Its row is in DESIGN.md "Leaves".
//
// OPA v1.23.0 (topdown/sets.go): intersection and union take one set whose every element must
// itself be a set; a non-set element is reported through the same SetOperand check as a non-set
// operand, so the error reads `operand 1 must be set but got <type>`, never a "set of sets"
// wording. Elements are visited in the set's sorted order, intersection keeps validating the
// remaining elements even once the running result is empty, and both answer the empty set for
// an empty input set. `and`/`or` are the two-set forms, checking operand 1 then operand 2.
// Membership and deduplication are by value (core/value.js keyOf), so 1 and 1.0 are one element
// and composite elements match structurally.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { EMPTY_SET, setOf } from '../core/value.js';

const intersect = (a, b) => setOf([...a].filter((v) => b.has(v)));
const unite = (a, b) => setOf([...a, ...b]);

function binary(name, combine) {
  return ([a, b]) => {
    operandOf(name, 1, a, 'set');
    operandOf(name, 2, b, 'set');
    return combine(a, b);
  };
}

// The validated elements of the set-of-sets operand, in sorted order; the first non-set
// element throws operand 1's set error, exactly as OPA's per-element SetOperand does.
function memberSets(name, value) {
  operandOf(name, 1, value, 'set');
  return [...value].map((elem) => operandOf(name, 1, elem, 'set'));
}

function intersection([value]) {
  const sets = memberSets('intersection', value);
  if (sets.length === 0) return EMPTY_SET;
  return sets.reduce(intersect);
}

function union([value]) {
  const sets = memberSets('union', value);
  if (sets.length === 0) return EMPTY_SET;
  return setOf(sets.flatMap((s) => [...s]));
}

defineBuiltin('and', { fn: binary('and', intersect) });
defineBuiltin('or', { fn: binary('or', unite) });
defineBuiltin('intersection', { fn: intersection });
defineBuiltin('union', { fn: union });
