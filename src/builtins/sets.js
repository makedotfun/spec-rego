// L049-sets: `&`, `|`, intersection, union. Its row is in DESIGN.md "Leaves".
//
// OPA v1.23.0's set builtins (topdown/binary.go: builtinBinaryAnd, builtinBinaryOr; topdown/sets.go:
// builtinSetIntersection, builtinSetUnion). Every operand is checked with builtins.SetOperand, so a
// non-set operand is `eval_type_error` in the form `<name>: operand <pos> must be set but got <type>`.
// For intersection and union the outer operand is checked first, then each element of it in the set's
// sorted order, and an element that is not a set reports the same operand-1 form (OPA checks the element
// with SetOperand at position 1), never an "operand 1 must be set of sets" form.
//
// Which spelling of an equal value stands in the result follows OPA's ast set operations, because a
// result's number text is observable (1 and 1.0 are one element, printed as written):
//   - Intersect iterates the smaller set (the left one on a tie) and keeps its terms;
//   - Union inserts the left set's terms first, and an equal term already present stands;
//   - intersection starts from the first inner set in the outer set's sorted order and intersects
//     each following one in turn, so a single inner set answers as itself;
//   - union gathers the inner sets in the outer set's sorted order, each in its own sorted order,
//     first spelling standing.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { EMPTY_SET, setOf } from '../core/value.js';

/** The set at operand `pos` of builtin `name`, or OPA's operand type error. */
function setOperand(name, pos, value) {
  return operandOf(name, pos, value, 'set');
}

/** Elements of both sets, spelled as the smaller set spells them (the left set on a tie), as OPA's Intersect. */
function intersect(left, right) {
  const [walked, probed] = left.size <= right.size ? [left, right] : [right, left];
  return setOf(walked.values().filter((value) => probed.has(value)));
}

/** Elements of either set, the left set's spelling of an equal value standing, as OPA's Union. */
function unite(left, right) {
  if (left.size === 0) return right;
  if (right.size === 0) return left;
  return setOf([...left.values(), ...right.values()]);
}

/** The inner sets of `outer`, each checked in sorted order, for intersection and union. */
function innerSets(name, outer) {
  return outer.values().map((value) => setOperand(name, 1, value));
}

function binaryAnd([left, right]) {
  const a = setOperand('and', 1, left);
  const b = setOperand('and', 2, right);
  if (a.size === 0 || b.size === 0) return EMPTY_SET;
  return intersect(a, b);
}

function binaryOr([left, right]) {
  const a = setOperand('or', 1, left);
  const b = setOperand('or', 2, right);
  return unite(a, b);
}

function setIntersection([outer]) {
  const sets = innerSets('intersection', setOperand('intersection', 1, outer));
  if (sets.length === 0) return EMPTY_SET;
  // Every inner set is checked above before any intersecting, where OPA checks each as it reaches
  // it; the first bad element in sorted order is the one reported either way, and no result is
  // observable when one is bad, so the answers agree.
  return sets.reduce((result, next) => intersect(result, next));
}

function setUnion([outer]) {
  const sets = innerSets('union', setOperand('union', 1, outer));
  return setOf(sets.flatMap((set) => set.values()));
}

defineBuiltin('and', { fn: binaryAnd });
defineBuiltin('or', { fn: binaryOr });
defineBuiltin('intersection', { fn: setIntersection });
defineBuiltin('union', { fn: setUnion });
