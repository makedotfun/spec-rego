// L049-sets: `&`, `|`, intersection, union. Its row is in DESIGN.md "Leaves".
//
// OPA's set builtins (topdown/builtins.go: builtinSetIntersect, builtinSetUnion and the infix
// `and`/`or`): the infix pair take two sets, intersection/union take one set whose elements are
// themselves sets. The empty set of sets intersects and unites to the empty set. Elements are
// compared by value, so composite elements and numbers of equal value in different spellings
// (1 and 1.0) are one element; core/value.js's RegoSet already keys elements that way, and
// setOf() deduplicates, so each builtin is a fold over values() with has() membership tests.
//
// A wrong operand type is OPA's eval_type_error through core/operands.js: `and: operand 1 must
// be set but got array`, and for a set holding a non-set, `union: operand 1 must be set of sets
// but got set containing number`. Whether the error is fatal is the evaluator's business.

import { operandElementError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isSet, setOf } from '../core/value.js';

// The set operand at position `pos`, or OPA's type error naming what arrived instead.
function setOperand(name, pos, value) {
  if (!isSet(value)) throw operandTypeError(name, pos, value, 'set');
  return value;
}

// The elements common to both sets, walking the smaller one.
function intersectPair(a, b) {
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  return setOf(small.values().filter((v) => large.has(v)));
}

// Every element of either set; setOf() keeps one copy of equal values.
function unionPair(a, b) {
  return setOf([...a.values(), ...b.values()]);
}

// The member sets of a set-of-sets operand, each checked, in the operand's order.
function memberSets(name, value) {
  const outer = setOperand(name, 1, value);
  for (const member of outer.values()) {
    if (!isSet(member)) throw operandElementError(name, 1, outer, member, 'set');
  }
  return outer.values();
}

// intersection(xs): the elements present in every member set; empty input, empty result.
// Folding from the smallest member keeps the intermediate sets small and stops early on empty.
function intersection([value]) {
  const members = [...memberSets('intersection', value)].sort((a, b) => a.size - b.size);
  if (members.length === 0) return setOf();
  let result = members[0];
  for (const member of members.slice(1)) {
    if (result.size === 0) break;
    result = intersectPair(result, member);
  }
  return result;
}

// union(xs): every element of every member set; empty input, empty result.
function union([value]) {
  const members = memberSets('union', value);
  return setOf(members.flatMap((member) => member.values()));
}

defineBuiltin('and', {
  fn: ([a, b]) => intersectPair(setOperand('and', 1, a), setOperand('and', 2, b)),
});
defineBuiltin('or', {
  fn: ([a, b]) => unionPair(setOperand('or', 1, a), setOperand('or', 2, b)),
});
defineBuiltin('intersection', { fn: intersection });
defineBuiltin('union', { fn: union });
