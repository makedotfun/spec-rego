// L063-json-remove: json.remove (G03-json-paths).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const getBinding = (query, extra = {}) => JSON.parse(rego({ query, ...extra }))[0].bindings.y;

test('json.remove deletes nested keys, shifts array elements, and prunes set items', () => {
  assert.deepEqual(
    getBinding('y := json.remove({"a": {"b": {"c": 7, "d": 8}}, "e": 9}, {"a/b/c", "e"})'),
    { a: { b: { d: 8 } } },
  );
  assert.deepEqual(
    getBinding('y := json.remove({"a": [{"b": 7, "c": 8}, {"d": 9}]}, ["a/0/b", "a/1"])'),
    { a: [{ c: 8 }] },
  );
  assert.deepEqual(
    getBinding('y := json.remove({"a": {"b": 7}, "c": 1}, {"a/b", "c"})'),
    { a: {} },
  );
  assert.deepEqual(
    getBinding('y := json.remove({"s": {"a", "b", "c"}}, {"s/b"})'),
    { s: ['a', 'c'] },
  );
});

test('json.remove preserves object on empty paths and handles escapes and non-string keys', () => {
  assert.deepEqual(getBinding('y := json.remove({"a": 1}, {""})'), { a: 1 });
  assert.deepEqual(getBinding('y := json.remove({"a": 1}, [[]])'), { a: 1 });
  assert.deepEqual(
    getBinding('y := json.remove({"a/b": {"~c": 1, "keep": 2}, "": 3}, {"///a~1b/~0c", "/"})'),
    { 'a/b': { keep: 2 } },
  );
  assert.deepEqual(
    getBinding('y := json.remove({1: {"k": 2, "z": 3}}, [[1, "k"]])'),
    { 1: { z: 3 } },
  );
});

test('json.remove reports exact OPA eval_type_error messages in strict mode', () => {
  assert.throws(
    () => rego({ query: 'y := json.remove(input.v, ["a"])', input: '{"v":"bad"}', strict: true }),
    (err) => err.code === 'eval_type_error' && err.message === 'json.remove: operand 1 must be object but got string',
  );
  assert.throws(
    () => rego({ query: 'y := json.remove({}, input.v)', input: '{"v":99}', strict: true }),
    (err) => err.code === 'eval_type_error' && err.message === 'json.remove: operand 2 must be one of {set, array} but got number',
  );
  assert.throws(
    () => rego({ query: 'y := json.remove({}, input.v)', input: '{"v":[{"k":1}]}', strict: true }),
    (err) => err.code === 'eval_type_error'
      && err.message === 'json.remove: operand 2 must be one of {set, array} containing string paths or array of path segments but got object',
  );
});
