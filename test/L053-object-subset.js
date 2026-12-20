// L053-object-subset: object.subset (DESIGN.md "Leaves"). Expected outcomes are OPA
// v1.23.0's: objects recurse, sets and arrays do not, an array super may take a set sub,
// and every other pairing is the eval_type_error in OPA's words.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, strict = false) => rego({ query, strict });
const bindings = (query, strict) => JSON.parse(run(query, strict)).map((row) => row.bindings ?? {});

test('objects: keys and values, recursively', () => {
  assert.deepEqual(bindings('x := object.subset({"a": 5, "b": 7}, {"a": 5})'), [{ x: true }]);
  assert.deepEqual(bindings('x := object.subset({"a": 5}, {"a": 5, "b": 7})'), [{ x: false }]);
  assert.deepEqual(bindings('x := object.subset({"a": 5, "b": 7}, {"a": 5, "b": 10})'), [{ x: false }]);
  assert.deepEqual(bindings('x := object.subset({"n": {"x": 10, "y": 15}}, {"n": {"x": 10}})'), [{ x: true }]);
  assert.deepEqual(bindings('x := object.subset({"n": {1, 2, 3}}, {"n": {2, 1}})'), [{ x: true }]);
  assert.deepEqual(bindings('x := object.subset({"n": [6, 7, 8, 9]}, {"n": [7, 8]})'), [{ x: true }]);
  assert.deepEqual(bindings('x := object.subset({"a": 5}, {})'), [{ x: true }]);
  assert.deepEqual(bindings('x := object.subset({}, {})'), [{ x: true }]);
  // A nested array/set pairing is not the top-level one: no subset across types.
  assert.deepEqual(bindings('x := object.subset({"n": [1, 2]}, {"n": {1}})'), [{ x: false }]);
});

test('sets: membership only, no recursion into elements', () => {
  assert.deepEqual(bindings('x := object.subset({1, 2, 3}, {3, 2})'), [{ x: true }]);
  assert.deepEqual(bindings('x := object.subset({1, 2, 3}, {2, 4})'), [{ x: false }]);
  assert.deepEqual(bindings('x := object.subset({1, {"a", "b", "c"}}, {{"a", "b", "c"}})'), [{ x: true }]);
  assert.deepEqual(bindings('x := object.subset({1, {"a", "b", "c"}}, {{"a", "b"}})'), [{ x: false }]);
  assert.deepEqual(bindings('x := object.subset({1, 2}, set())'), [{ x: true }]);
});

test('arrays: sub appears contiguously, in order', () => {
  assert.deepEqual(bindings('x := object.subset([1, 2, 3, 4, 5, 6], [3, 4, 5])'), [{ x: true }]);
  assert.deepEqual(bindings('x := object.subset([1, 2, 3, 4, 5, 6], [4, 5, 6])'), [{ x: true }]);
  assert.deepEqual(bindings('x := object.subset([1, 2, 3, 4, 5, 6], [1, 3])'), [{ x: false }]);
  assert.deepEqual(bindings('x := object.subset([1, 1, 2], [1, 2])'), [{ x: true }]);
  assert.deepEqual(bindings('x := object.subset([1, 2], [])'), [{ x: true }]);
  assert.deepEqual(bindings('x := object.subset([], [])'), [{ x: true }]);
  assert.deepEqual(bindings('x := object.subset([1], [1, 2])'), [{ x: false }]);
});

test('an array super with a set sub: membership in any order', () => {
  assert.deepEqual(bindings('x := object.subset([1, 2, 3, 4], {4, 3, 2})'), [{ x: true }]);
  assert.deepEqual(bindings('x := object.subset([1, 2, 3, 4], {9, 8})'), [{ x: false }]);
  assert.deepEqual(bindings('x := object.subset([1], set())'), [{ x: true }]);
  assert.deepEqual(bindings('x := object.subset([], set())'), [{ x: false }]);
});

test('every other pairing is a builtin error', () => {
  const message = /object\.subset: both arguments object\.subset must be of the same type or array and set/;
  assert.equal(run('x := object.subset({1, 2}, [1])'), '[]');
  assert.throws(() => run('x := object.subset({1, 2}, [1])', true), message);
  assert.throws(() => run('x := object.subset({"a": 1}, [1])', true), message);
  assert.throws(() => run('x := object.subset([1], {"a": 1})', true), message);
  assert.throws(() => rego({ query: 'x := object.subset(input, input)', input: '1', strict: true }), message);
});
