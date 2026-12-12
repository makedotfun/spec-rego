// L051-object-remove-filter: object.remove and object.filter (DESIGN.md "Leaves"). Expected outcomes are
// OPA v1.23.0's: keys (a set, an array, or an object whose values are ignored) names top-level keys only, and a
// key may be any value.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, input, strict = false) => rego({ query, input, strict });
const bindings = (query, input, strict) =>
  JSON.parse(run(query, input, strict)).map((row) => row.bindings ?? {});

test('remove and filter by a set of keys', () => {
  assert.deepEqual(bindings('x := object.remove({"a": 1, "b": {"c": 3}, "d": 4}, {"b", "d"})'), [{ x: { a: 1 } }]);
  assert.deepEqual(bindings('x := object.filter({"a": 1, "b": {"c": 3}, "d": 4}, {"b", "d"})'), [
    { x: { b: { c: 3 }, d: 4 } },
  ]);
  // A nested value is kept or dropped whole: naming "a" never reaches inside it.
  assert.deepEqual(bindings('x := object.filter({"a": {"b": {"c": 7, "d": 8}}, "e": 9}, {"a"})'), [
    { x: { a: { b: { c: 7, d: 8 } } } },
  ]);
  assert.deepEqual(bindings('x := object.remove({"a": {"b": 1}, "e": 9}, {"a"})'), [{ x: { e: 9 } }]);
});

test('keys as an array or as an object (its values ignored)', () => {
  assert.deepEqual(bindings('x := object.remove({"a": 1, "b": 2, "c": 3}, ["c", "a"])'), [{ x: { b: 2 } }]);
  assert.deepEqual(bindings('x := object.filter({"a": 1, "b": 2, "c": 3}, ["c", "a"])'), [{ x: { a: 1, c: 3 } }]);
  assert.deepEqual(bindings('x := object.remove({"a": 1, "b": 2}, {"b": "ignored"})'), [{ x: { a: 1 } }]);
  assert.deepEqual(bindings('x := object.filter({"a": 1, "b": 2}, {"b": [1, 2]})'), [{ x: { b: 2 } }]);
  // A nested object spec still names only its top-level keys.
  assert.deepEqual(bindings('x := object.remove({"a": {"b": {"c": 2}}, "x": 123}, {"a": {"b": {"foo": "bar"}}})'), [
    { x: { x: 123 } },
  ]);
  assert.deepEqual(bindings('x := object.filter({"a": {"b": 1}, "x": 2}, {"a": {"b": true}})'), [
    { x: { a: { b: 1 } } },
  ]);
});

test('empty keys, empty object, keys that are not there', () => {
  for (const keys of ['set()', '[]', '{}']) {
    assert.deepEqual(bindings(`x := object.remove({"a": 1}, ${keys})`), [{ x: { a: 1 } }]);
    assert.deepEqual(bindings(`x := object.filter({"a": 1}, ${keys})`), [{ x: {} }]);
  }
  assert.deepEqual(bindings('x := object.remove({}, {"a"})'), [{ x: {} }]);
  assert.deepEqual(bindings('x := object.filter({}, {"a"})'), [{ x: {} }]);
  assert.deepEqual(bindings('x := object.remove({"a": 1}, {"z"})'), [{ x: { a: 1 } }]);
  assert.deepEqual(bindings('x := object.filter({"a": 1}, {"z"})'), [{ x: {} }]);
});

test('keys of any type, matched by value', () => {
  assert.deepEqual(bindings('x := object.remove({"a": 1, [[7]]: 2, 1.0: 3, true: 4, null: 5}, {[[7]], 1})'), [
    { x: { a: 1, true: 4, null: 5 } },
  ]);
  assert.deepEqual(bindings('x := object.filter({"a": 1, [[7]]: 2, {1, 2}: 3}, {[[7]], {2, 1}})'), [
    { x: { '[[7]]': 2, '[1,2]': 3 } },
  ]);
  // An array element is a key itself, never a path: ["a", "b"] names the array key, not a.b.
  assert.deepEqual(bindings('x := object.remove({"a": {"b": 1}, ["a", "b"]: 2}, [["a", "b"]])'), [
    { x: { a: { b: 1 } } },
  ]);
  // Duplicate names in an array are one key.
  assert.deepEqual(bindings('x := object.remove({"a": 1, "b": 2}, ["a", "a"])'), [{ x: { b: 2 } }]);
});

test('the argument object is not changed', () => {
  const input = '{"o": {"a": 1, "b": {"c": 3}}}';
  assert.deepEqual(bindings('x := object.remove(input.o, {"a"}); y := input.o', input), [
    { x: { b: { c: 3 } }, y: { a: 1, b: { c: 3 } } },
  ]);
  assert.deepEqual(bindings('x := object.filter(input.o, {"a"}); y := input.o', input), [
    { x: { a: 1 }, y: { a: 1, b: { c: 3 } } },
  ]);
});

test('operand errors, strict and not', () => {
  const bad = [
    ['object.remove', '{"o": [1]}', 'x := object.remove(input.o, {"a"})', 'object.remove: operand 1 must be object but got array'],
    ['object.filter', '{"o": "s"}', 'x := object.filter(input.o, {"a"})', 'object.filter: operand 1 must be object but got string'],
    ['object.remove', '{"k": "a"}', 'x := object.remove({"a": 1}, input.k)', 'object.remove: operand 2 must be one of {object, set, array} but got string'],
    ['object.filter', '{"k": 22}', 'x := object.filter({"a": 1}, input.k)', 'object.filter: operand 2 must be one of {object, set, array} but got number'],
    ['object.remove', '{"k": null}', 'x := object.remove({"a": 1}, input.k)', 'object.remove: operand 2 must be one of {object, set, array} but got null'],
    ['object.filter', '{"k": true}', 'x := object.filter({"a": 1}, input.k)', 'object.filter: operand 2 must be one of {object, set, array} but got boolean'],
  ];
  for (const [, input, query, message] of bad) {
    assert.throws(
      () => run(query, input, true),
      (err) => {
        assert.deepEqual([err.name, err.code, err.message], ['RegoError', 'eval_type_error', message]);
        return true;
      },
    );
    // Not strict: the call is undefined, so the query has no rows.
    assert.equal(run(query, input), '[]');
  }
});
