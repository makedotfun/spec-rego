// L049-sets: `&`, `|`, intersection, union.
// OPA's set operations (topdown/builtins.go: builtinAnd, builtinOr; topdown/sets.go:
// builtinSetIntersection, builtinSetUnion). All four require set operands; intersection
// and union require a set of sets and return the empty set when given an empty outer set.

import { operandElementError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { EMPTY_SET, isSet, setOf } from '../core/value.js';

function intersectTwo(left, right) {
  const [small, big] = left.size <= right.size ? [left, right] : [right, left];
  const out = [];
  for (const item of small) {
    if (big.has(item)) out.push(item);
  }
  return out.length === 0 ? EMPTY_SET : setOf(out);
}

function collectSets(name, raw) {
  const outer = operandOf(name, 1, raw, 'set');
  const members = [];
  for (const item of outer) {
    if (!isSet(item)) throw operandElementError(name, 1, outer, item, 'set');
    members.push(item);
  }
  return members;
}

function builtinAnd([a, b]) {
  return intersectTwo(operandOf('and', 1, a, 'set'), operandOf('and', 2, b, 'set'));
}

function builtinOr([a, b]) {
  const left = operandOf('or', 1, a, 'set');
  const right = operandOf('or', 2, b, 'set');
  return setOf([...left, ...right]);
}

function builtinIntersection([xs]) {
  const members = collectSets('intersection', xs);
  if (members.length === 0) return EMPTY_SET;
  let acc = members[0];
  for (let i = 1; i < members.length; i++) {
    acc = intersectTwo(acc, members[i]);
    if (acc.size === 0) return EMPTY_SET;
  }
  return acc;
}

function builtinUnion([xs]) {
  const members = collectSets('union', xs);
  if (members.length === 0) return EMPTY_SET;
  const out = [];
  for (const s of members) {
    for (const item of s) out.push(item);
  }
  return out.length === 0 ? EMPTY_SET : setOf(out);
}

defineBuiltin('and', { fn: builtinAnd });
defineBuiltin('or', { fn: builtinOr });
defineBuiltin('intersection', { fn: builtinIntersection });
defineBuiltin('union', { fn: builtinUnion });
