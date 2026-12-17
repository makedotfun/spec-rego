// L049-sets: `&`, `|`, intersection, union. Its row is in DESIGN.md "Leaves".
//
// OPA's v1/topdown/binary.go (builtinBinaryAnd, builtinBinaryOr) and v1/topdown/sets.go (builtinSetIntersection,
// builtinSetUnion); Open Policy Agent is copyright The OPA Authors, Apache License 2.0 (NOTICE.md). Every operand must
// be a set (operand 1 named first); an empty operand set short-circuits. Of equal elements the set keeps the element
// of the set it iterates first: `&` iterates the smaller set (the first on a tie), `|` the first operand's elements
// first, and intersection/union walk the outer set in compare() order.

import { operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { EMPTY_SET, isSet, setOf } from '../core/value.js';

/** `value` as a set, or OPA's operand type error for operand `pos`. */
function asSet(name, value, pos) {
  if (!isSet(value)) throw operandTypeError(name, pos, value, 'set');
  return value;
}

/** OPA's Set.Intersect: the smaller set is iterated, and its elements are the ones kept. */
function intersect(a, b) {
  const first = b.size < a.size ? b : a;
  const second = first === a ? b : a;
  const kept = [];
  for (const element of first.values()) if (second.has(element)) kept.push(element);
  return setOf(kept);
}

function setAnd([a, b]) {
  const left = asSet('and', a, 1);
  const right = asSet('and', b, 2);
  if (left.size === 0 || right.size === 0) return EMPTY_SET;
  return intersect(left, right);
}

function setOr([a, b]) {
  const left = asSet('or', a, 1);
  const right = asSet('or', b, 2);
  if (left.size === 0) return right;
  if (right.size === 0) return left;
  return setOf([...left.values(), ...right.values()]);
}

/** The member sets of the outer set `outer`, each checked as a set (operand 1, as OPA's SetOperand reports it). */
function memberSets(name, outer) {
  const sets = [];
  for (const element of outer.values()) sets.push(asSet(name, element, 1));
  return sets;
}

function setIntersection([value]) {
  const outer = asSet('intersection', value, 1);
  if (outer.size === 0) return EMPTY_SET;
  let result = null;
  for (const member of memberSets('intersection', outer)) result = result === null ? member : intersect(result, member);
  return result;
}

function setUnion([value]) {
  const outer = asSet('union', value, 1);
  const elements = [];
  for (const member of memberSets('union', outer)) elements.push(...member.values());
  return setOf(elements);
}

defineBuiltin('and', { fn: setAnd });
defineBuiltin('or', { fn: setOr });
defineBuiltin('intersection', { fn: setIntersection });
defineBuiltin('union', { fn: setUnion });
