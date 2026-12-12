// L052-object-union: object.union, object.union_n (the recursive merge). Its row is in DESIGN.md "Leaves".
//
// OPA's object.union(a, b) (topdown/object.go) merges two objects recursively: a key in both whose values are
// both objects merges those values the same way, and every other shared key takes b's value whole — a set, an
// array or a scalar is replaced, never merged into. A key in only one side stands as it is; of two equal keys
// a's spelling stands, as objectOf keeps the first. Neither argument changes: values are frozen and the result
// is built new, sharing untouched subtrees with its arguments. object.union_n folds union over an array of
// objects left to right, so a later object wins over an earlier one; the empty array gives the empty object.
//
// Operand errors are OPA's words through core/operands.js: a non-object operand of union, a non-array operand
// of union_n and a non-object element of union_n's array are eval_type_error. Whether that stops the query or
// leaves the call undefined is the evaluator's (DESIGN.md "Builtin errors, strict and not").
//
// The merge runs on an explicit stack, as core/value.js's keyOf and compare do, so a deeply nested document
// merges without spending call stack per level.

import { operandElementError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { EMPTY_OBJECT, isObject, objectOf } from '../core/value.js';

/**
 * The recursive merge of objects `a` and `b`. A slot is a merge still to build: its `pairs` are read when its
 * level is visited, and a pair whose value is a slot waits for that slot's object. Slots are collected parent
 * before child, so building them in reverse builds every child before the parent that holds it.
 */
function union(a, b) {
  const root = {};
  const stack = [{ a, b, slot: root }];
  const slots = [];
  while (stack.length > 0) {
    const { a: x, b: y, slot } = stack.pop();
    slots.push(slot);
    const pairs = [];
    slot.pairs = pairs;
    for (const [k, v] of x.entries()) {
      const other = y.get(k);
      if (other === undefined) {
        pairs.push([k, v]);
      } else if (isObject(v) && isObject(other)) {
        const child = {};
        pairs.push([k, child]);
        stack.push({ a: v, b: other, slot: child });
      } else {
        pairs.push([k, other]);
      }
    }
    for (const [k, v] of y.entries()) {
      if (!x.has(k)) pairs.push([k, v]);
    }
  }
  const waiting = new Set(slots);
  for (let i = slots.length - 1; i >= 0; i -= 1) {
    const slot = slots[i];
    slot.value = objectOf(slot.pairs.map(([k, v]) => [k, waiting.has(v) ? v.value : v]));
  }
  return root.value;
}

defineBuiltin('object.union', {
  fn: ([a, b]) => union(operandOf('object.union', 1, a, 'object'), operandOf('object.union', 2, b, 'object')),
});

defineBuiltin('object.union_n', {
  fn: ([arr]) => {
    operandOf('object.union_n', 1, arr, 'array');
    let result = EMPTY_OBJECT;
    for (const elem of arr) {
      if (!isObject(elem)) throw operandElementError('object.union_n', 1, arr, elem, 'object');
      result = union(result, elem);
    }
    return result;
  },
});
