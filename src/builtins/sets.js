// L049-sets: `&`, `|`, intersection, union. Its row is in DESIGN.md "Leaves".
//
// OPA's set builtins (v1/topdown/aggregates.go): `and`/`or` are the infix `&`/`|` over two sets, and
// intersection/union fold a set of sets -- the empty set of sets is the empty set either way. Elements are
// compared by value (core/value.js keyOf, through RegoSet.has), so 1 and 1.0 are one element. Every operand
// and every element of the folded set is checked as a set, in compare() order of the elements, and a wrong
// type is the eval_type_error `<name>: operand 1 must be set but got <type>` (operand 2 for the right side
// of `&`/`|`), built by operandOf in OPA's words. Whether that error is fatal is the evaluator's business.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { setOf } from '../core/value.js';

function setOperand(name, pos, value) {
  return operandOf(name, pos, value, 'set');
}

function and([a, b]) {
  setOperand('and', 1, a);
  setOperand('and', 2, b);
  const [small, big] = a.size <= b.size ? [a, b] : [b, a];
  return setOf(small.values().filter((v) => big.has(v)));
}

function or([a, b]) {
  setOperand('or', 1, a);
  setOperand('or', 2, b);
  return setOf([...a.values(), ...b.values()]);
}

// The sets of a set-of-sets operand, each checked in the operand's compare() order.
function setsOf(name, value) {
  setOperand(name, 1, value);
  return value.values().map((elem) => setOperand(name, 1, elem));
}

function intersection([value]) {
  const sets = setsOf('intersection', value);
  if (sets.length === 0) return setOf();
  const [first, ...rest] = sets;
  return setOf(first.values().filter((v) => rest.every((s) => s.has(v))));
}

function union([value]) {
  const sets = setsOf('union', value);
  return setOf(sets.flatMap((s) => s.values()));
}

defineBuiltin('and', { fn: and });
defineBuiltin('or', { fn: or });
defineBuiltin('intersection', { fn: intersection });
defineBuiltin('union', { fn: union });
