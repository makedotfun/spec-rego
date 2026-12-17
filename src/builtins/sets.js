// L049-sets: `&`, `|`, intersection, union. Its row is in DESIGN.md "Leaves".
//
// OPA v1.23.0's set builtins (topdown/binary.go builtinBinaryAnd/builtinBinaryOr and
// topdown/sets.go builtinIntersection/builtinUnion): `&` is the elements of the left set
// that are also in the right, `|` every element of either, intersection the elements
// common to every set in a set of sets (the empty set of sets gives the empty set, not a
// universal set), and union every element of any of them (likewise empty for none).
// Membership is by value, so 1 and 1.0 are one element; of two equal elements the one
// reached first stands, as setOf keeps it: the left operand's for `&` and `|`, and for
// intersection/union the first inner set in compare() order that holds it, since a set
// iterates in that order. A wrong operand type is eval_type_error in OPA's words, checked
// left operand first, and for a set of sets in the outer set's iteration order; whether
// that error is fatal is the evaluator's strict switch, never decided here.

import { operandElementError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isSet, setOf } from '../core/value.js';

// The set operand at `pos` of builtin `name`, or its eval_type_error.
function setOperand(name, pos, value) {
  if (!isSet(value)) throw operandTypeError(name, pos, value, 'set');
  return value;
}

// The inner sets of the set-of-sets operand of `name`, each checked in iteration order.
function innerSets(name, value) {
  const outer = setOperand(name, 1, value);
  const sets = [];
  for (const elem of outer.values()) {
    if (!isSet(elem)) throw operandElementError(name, 1, outer, elem, 'set');
    sets.push(elem);
  }
  return sets;
}

function intersectPair([a, b]) {
  const left = setOperand('and', 1, a);
  const right = setOperand('and', 2, b);
  return setOf(left.values().filter((elem) => right.has(elem)));
}

function unionPair([a, b]) {
  const left = setOperand('or', 1, a);
  const right = setOperand('or', 2, b);
  return setOf([...left.values(), ...right.values()]);
}

function intersection([value]) {
  const sets = innerSets('intersection', value);
  if (sets.length === 0) return setOf();
  const [first, ...rest] = sets;
  return setOf(first.values().filter((elem) => rest.every((set) => set.has(elem))));
}

function union([value]) {
  const sets = innerSets('union', value);
  return setOf(sets.flatMap((set) => set.values()));
}

defineBuiltin('and', { fn: intersectPair });
defineBuiltin('or', { fn: unionPair });
defineBuiltin('intersection', { fn: intersection });
defineBuiltin('union', { fn: union });
