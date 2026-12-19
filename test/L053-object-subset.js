// L053-object-subset: object.subset (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's:
// object.subset(super, sub) recurses through nested objects into matching composite pairs only, compares
// sets by exact elements, arrays as a contiguous run in order, and counts an array super against a set sub
// with repeats included; a mismatched top-level pairing is an eval_type_error, never false.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings?.x);

test('objects: every key of sub, recursively', () => {
  assert.deepEqual(bound('x := object.subset({"a": 5, "b": 7, "c": 15}, {"a": 5})'), [true]);
  assert.deepEqual(bound('x := object.subset({"a": 5}, {"a": 5, "b": 7})'), [false]);
  assert.deepEqual(bound('x := object.subset({"a": 5, "b": 7}, {"a": 5, "b": 10})'), [false]);
  assert.deepEqual(bound('x := object.subset({"a": {"x": 10, "y": 15, "z": 20}}, {"a": {"x": 10, "y": 15}})'), [true]);
  assert.deepEqual(bound('x := object.subset({"a": {"s": {1, 2, 3, 4}, "r": [6, 7, 8, 9]}}, {"a": {"s": {4, 1}, "r": [6, 7]}})'), [true]);
  assert.deepEqual(bound('x := object.subset({"a": {"x": 10}}, {"a": 10})'), [false]);
  assert.deepEqual(bound('x := object.subset({"a": [1, 2]}, {"a": {1}})'), [false]);
  assert.deepEqual(bound('x := object.subset({"a": [1, 2, 3]}, {"a": [1, 3]})'), [false]);
  assert.deepEqual(bound('x := object.subset({}, {})'), [true]);
  assert.deepEqual(bound('x := object.subset({"a": 1}, {})'), [true]);
});

test('sets by exact elements, arrays as a contiguous run in order', () => {
  assert.deepEqual(bound('x := object.subset({1, 2, 3}, {3, 2})'), [true]);
  assert.deepEqual(bound('x := object.subset({3, 2}, {1, 2, 3})'), [false]);
  assert.deepEqual(bound('x := object.subset({1, 2, {"a", "b", "c"}}, {2, {"a", "b", "c"}})'), [true]);
  assert.deepEqual(bound('x := object.subset({1, 2, {"a", "b", "c"}}, {2, {"a", "b"}})'), [false]);
  assert.deepEqual(bound('x := object.subset([1, 2, 3, 4, 5, 6], [3, 4, 5])'), [true]);
  assert.deepEqual(bound('x := object.subset([1, 2, 3, 4, 5, 6], [4, 5, 6, 8])'), [false]);
  assert.deepEqual(bound('x := object.subset([1, 2, 3], [1, 2, 3])'), [true]);
  assert.deepEqual(bound('x := object.subset([1, 2, 3], [1, 3])'), [false]);
  assert.deepEqual(bound('x := object.subset([1, 2, 3], [3, 2])'), [false]);
  assert.deepEqual(bound('x := object.subset([1, 2, 1, 2], [2, 1, 2])'), [true]);
  assert.deepEqual(bound('x := object.subset([1], [1, 1])'), [false]);
  assert.deepEqual(bound('x := object.subset([], [])'), [true]);
  assert.deepEqual(bound('x := object.subset([1], [])'), [true]);
});

test('an array super with a set sub counts repeats, as OPA v1.23.0 does', () => {
  assert.deepEqual(bound('x := object.subset([1, 2, 3, 4, 5, 6], {4, 3, 2})'), [true]);
  assert.deepEqual(bound('x := object.subset([1, 2, 3, 4, 5, 6], {9, 8, 7})'), [false]);
  assert.deepEqual(bound('x := object.subset(["a", "a"], {"a", "b"})'), [true]);
  assert.deepEqual(bound('x := object.subset(["a", "a"], {"a"})'), [true]);
  assert.deepEqual(bound('x := object.subset([1, 2, 1], {1, 2})'), [true]);
  assert.deepEqual(bound('x := object.subset([], set())'), [false]);
  assert.deepEqual(bound('x := object.subset([1], set())'), [true]);
});

test('a mismatched pairing errors strictly and is undefined otherwise, never false', () => {
  const message = 'object.subset: both arguments object.subset must be of the same type or array and set';
  const queries = [
    'x := object.subset(input.o, input.a)',
    'x := object.subset(input.a, input.o)',
    'x := object.subset(input.a, input.str)',
    'x := object.subset(input.str, input.o)',
  ];
  for (const query of queries) {
    const input = '{"a":[1,2,3],"o":{"a":1},"str":"s"}';
    assert.deepEqual(bound(query, { input }), []);
    assert.throws(() => rego({ query, input, strict: true }), {
      name: 'RegoError',
      code: 'eval_type_error',
      message,
    });
  }
  assert.deepEqual(bound('x := object.subset({4, 3, 2}, [1, 2])'), []);
  assert.throws(() => rego({ query: 'x := object.subset({4, 3, 2}, [1, 2])', strict: true }), {
    name: 'RegoError',
    code: 'eval_type_error',
    message,
  });
});

test('deeply nested objects do not overflow the stack', () => {
  const depth = 10000;
  const deep = '{"a":'.repeat(depth) + '1' + '}'.repeat(depth);
  const input = `{"a":${deep},"b":${deep}}`;
  assert.deepEqual(bound('x := object.subset(input.a, input.b)', { input }), [true]);
  const shallow = `{"a":${deep},"b":${'{"a":'.repeat(depth) + '2' + '}'.repeat(depth)}}`;
  assert.deepEqual(bound('x := object.subset(input.a, input.b)', { input: shallow }), [false]);
});
