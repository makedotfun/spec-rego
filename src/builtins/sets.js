// L049. Semantics follow OPA v1.23.0 v1/topdown/binary.go, sets.go and v1/ast/term.go.
// Copyright 2016, 2017 The OPA Authors. Apache-2.0, see NOTICE.md.
import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { EMPTY_SET, setOf } from '../core/value.js';

function meet(a, b) {
  // The smaller operand supplies matching terms, with ties going to the left.
  const [few, many] = a.size <= b.size ? [a, b] : [b, a];
  if (!few.size) return EMPTY_SET;
  return setOf(few.values().filter((item) => many.has(item)));
}

function* members(sets) {
  for (const s of sets) yield* s;
}

function pair(name, [a, b]) {
  operandOf(name, 1, a, 'set');
  operandOf(name, 2, b, 'set');
  if (name === 'and') return meet(a, b);
  if (!a.size || !b.size) return a.size ? a : b;
  return setOf(members([a, b]));
}

function combine(name, [outer]) {
  operandOf(name, 1, outer, 'set');
  // Even an empty intermediate intersection must not hide a later type error.
  for (const item of outer) operandOf(name, 1, item, 'set');
  if (name === 'union') return setOf(members(outer));
  return outer.size ? outer.values().reduce(meet) : EMPTY_SET;
}

for (const name of ['and', 'or']) defineBuiltin(name, { fn: (args) => pair(name, args) });
for (const name of ['intersection', 'union']) defineBuiltin(name, { fn: (args) => combine(name, args) });
