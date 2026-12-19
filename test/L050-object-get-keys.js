// L050-object-get-keys: object.get (a key or a path), object.keys (DESIGN.md "Leaves"). Expected outcomes
// are OPA v1.23.0's: a key is looked up by value, an array key is a path walked through objects and arrays
// with the default answering every failed step, and object.keys is the set of the object's keys.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings?.x);

test('object.get by a key, found and missing', () => {
  assert.deepEqual(bound('x := object.get({"a": "b"}, "a", "c")'), ['b']);
  assert.deepEqual(bound('x := object.get({"a": "b"}, "c", "c")'), ['c']);
  assert.deepEqual(bound('x := object.get({1: 2}, 1.0, 3)'), [2]);
  assert.deepEqual(bound('x := object.get({1: 2}, 2, 3)'), [3]);
  assert.deepEqual(bound('x := object.get({{"a": 1}: "v"}, {"a": 1}, "d")'), ['v']);
  assert.deepEqual(bound('x := object.get({{1, 2}: "v"}, {2, 1}, "d")'), ['v']);
  assert.deepEqual(bound('object.get({"a": "b"}, "a", "c", x)'), ['b']);
});

test('object.get by a path', () => {
  assert.deepEqual(bound('x := object.get({"a": 1}, [], 2)'), [{ a: 1 }]);
  assert.deepEqual(bound('x := object.get({"a": {"b": {"c": 1}}}, ["a", "b", "c"], 2)'), [1]);
  assert.deepEqual(bound('x := object.get({"a": {"b": 1}}, ["b", "a"], 2)'), [2]);
  assert.deepEqual(bound('x := object.get({1: {"b": {[1, 2, 3]: 1}}}, [1, "b", [1, 2, 3]], 2)'), [1]);
  assert.deepEqual(bound('x := object.get({"a": [10, 20]}, ["a", 1], 2)'), [20]);
  assert.deepEqual(bound('x := object.get({"a": [10, 20]}, ["a", 1.0], 2)'), [20]);
  assert.deepEqual(bound('x := object.get({"a": [{"c": 1}]}, ["a", 0, "c"], 2)'), [1]);
});

test('a failed path step answers the default, never an error', () => {
  assert.deepEqual(bound('x := object.get({"a": [1, 2, 3]}, ["a", "b"], 2)'), [2]);
  assert.deepEqual(bound('x := object.get({"a": [1, 2, 3]}, ["a", 3], 2)'), [2]);
  assert.deepEqual(bound('x := object.get({"a": [1, 2, 3]}, ["a", -1], 2)'), [2]);
  assert.deepEqual(bound('x := object.get({"a": [1, 2, 3]}, ["a", 1.5], 2)'), [2]);
  assert.deepEqual(bound('x := object.get({"a": [10, 20]}, ["a", 1e0], 2)'), [2]);
  assert.deepEqual(bound('x := object.get({"a": [10, 20]}, ["a", 1.000000000000000000], 2)'), [2]);
  assert.deepEqual(bound('x := object.get({"a": "s"}, ["a", 0], 2)'), [2]);
  assert.deepEqual(bound('x := object.get({"a": {1, 2}}, ["a", 1], 2)'), [2]);
  assert.deepEqual(bound('x := object.get({"a": null}, ["a", "b"], 2)'), [2]);
});

test('object.keys is the set of keys, of whatever type', () => {
  assert.deepEqual(bound('x := object.keys({"a": 1, "b": 2})'), [['a', 'b']]);
  assert.deepEqual(bound('x := object.keys({1: 1, 2: 2})'), [[1, 2]]);
  assert.deepEqual(bound('x := object.keys({{"a": 1}: 1, {"b": 2}: 2})'), [[{ a: 1 }, { b: 2 }]]);
  assert.deepEqual(bound('x := object.keys({{"a"}: 1, {"b"}: 2})'), [[['a'], ['b']]]);
  assert.deepEqual(bound('x := object.keys({["a"]: 1, ["b"]: 2})'), [[['a'], ['b']]]);
  assert.deepEqual(bound('x := object.keys({})'), [[]]);
});

test('a non-object operand errors strictly and is undefined otherwise', () => {
  const cases = [
    ['x := object.get(input.obj, ["a"], 2)', 'object.get: operand 1 must be object but got string'],
    ['x := object.keys(input.obj)', 'object.keys: operand 1 must be object but got string'],
  ];
  for (const [query, message] of cases) {
    const input = '{"obj":"s"}';
    assert.deepEqual(bound(query, { input }), []);
    assert.throws(() => rego({ query, input, strict: true }), {
      name: 'RegoError',
      code: 'eval_type_error',
      message,
    });
  }
});
