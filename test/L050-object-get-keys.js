// L050-object-get-keys: object.get, object.keys (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's,
// compared as whole result JSON.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const input = '{"obj":"object","arr":[10,20]}';
const run = (query) => rego({ query, input, strict: true });
const bound = (query) => JSON.parse(run(query)).map((row) => row.bindings?.x);
function error(query, code, message) {
  assert.throws(() => run(query), (err) => {
    assert.deepEqual([err.name, err.code, err.message], ['RegoError', code, message]);
    return true;
  }, query);
}

test('object.get answers a key of any type or the default', () => {
  assert.deepEqual(bound('x := object.get({"a": "b"}, "a", "c")'), ['b']);
  assert.deepEqual(bound('x := object.get({"a": "b"}, "c", "c")'), ['c']);
  assert.deepEqual(bound('x := object.get({1: 2}, 1.0, 3)'), [2]);
  assert.deepEqual(bound('x := object.get({[1, 2]: 3}, [1, 2], 4)'), [4]);
  assert.equal(run('x := object.get({"a": 1}, "a", 2)'),
    '[{"bindings":{"x":1},"expressions":[{"text":"x := object.get({\\"a\\": 1}, \\"a\\", 2)","value":true}]}]');
});

test('an array key is a path through objects and arrays', () => {
  assert.deepEqual(bound('x := object.get({"a": 1}, [], 2)'), [{ a: 1 }]);
  assert.deepEqual(bound('x := object.get({"a": {"b": [1, 2, 3]}}, ["a", "b", 1], 9)'), [2]);
  assert.deepEqual(bound('x := object.get({"a": {"b": [{"c": 1}]}}, ["a", "b", 0, "c"], 2)'), [1]);
  assert.deepEqual(bound('x := object.get({1: {"b": {[1, 2, 3]: 1}}}, [1, "b", [1, 2, 3]], 2)'), [1]);
  assert.deepEqual(bound('x := object.get({"a": [1, 2]}, ["a", 5], 9)'), [9]);
  assert.deepEqual(bound('x := object.get({"a": [1, 2]}, ["a", -1], 9)'), [9]);
  assert.deepEqual(bound('x := object.get({"a": [1, 2]}, ["a", "0"], 9)'), [9]);
  assert.deepEqual(bound('x := object.get({"a": 1}, ["a", "b"], 9)'), [9]);
});

test('a path steps into a set by membership, answering the step itself', () => {
  assert.deepEqual(bound('x := object.get({"s": {1, 2}}, ["s", 1], 9)'), [1]);
  assert.deepEqual(bound('x := object.get({"s": {1, 2}}, ["s", 3], 9)'), [9]);
  assert.equal(run('x := object.get({"s": {1, 2}}, ["s", 1.0], 9)'),
    '[{"bindings":{"x":1.0},"expressions":[{"text":"x := object.get({\\"s\\": {1, 2}}, [\\"s\\", 1.0], 9)","value":true}]}]');
  assert.deepEqual(bound('x := object.get({"s": {{"a": 3}}}, ["s", {"a": 3}, "a"], 9)'), [3]);
  assert.deepEqual(bound('x := object.get({"a": [10, 20]}, ["a", 1.00000000000000000000], 9)'), [9]);
  assert.deepEqual(bound('x := object.get({"a": [10, 20]}, ["a", 1e0], 9)'), [9]);
});

test('object.keys answers the set of keys', () => {
  assert.deepEqual(bound('x := object.keys({"b": 2, "a": 1})'), [['a', 'b']]);
  assert.deepEqual(bound('x := object.keys({2: 2, 1: 1, "a": 3, null: 4, true: 5})'),
    [[null, true, 1, 2, 'a']]);
  assert.deepEqual(bound('x := object.keys({})'), [[]]);
  assert.equal(run('x := object.keys({"a": 1})'),
    '[{"bindings":{"x":["a"]},"expressions":[{"text":"x := object.keys({\\"a\\": 1})","value":true}]}]');
});

test('a non-object operand is the builtin type error', () => {
  error('x := object.get(input.obj, ["a"], 2)', 'eval_type_error',
    'object.get: operand 1 must be object but got string');
  error('x := object.keys(input.obj)', 'eval_type_error',
    'object.keys: operand 1 must be object but got string');
});
