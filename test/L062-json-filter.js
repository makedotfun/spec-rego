// L062-json-filter: json.filter (G03-json-paths).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const evalX = (query, extra = {}) => JSON.parse(rego({ query, ...extra }))[0].bindings.x;

test('json.filter handles nested objects, arrays, sets, and conflicting paths', () => {
  assert.deepEqual(
    evalX('x := json.filter({"a": {"b": {"c": 7, "d": 8}}, "e": 9}, {"a/b/c", "e"})'),
    { a: { b: { c: 7 } }, e: 9 },
  );
  assert.deepEqual(
    evalX('x := json.filter({"a": [{"b": 7, "c": 8}, {"d": 9}]}, ["a/0/b", "a/1"])'),
    { a: [{ b: 7 }, { d: 9 }] },
  );
  assert.deepEqual(
    evalX('x := json.filter({"a": {"b": 7}}, {"a", "a/b"})'),
    { a: { b: 7 } },
  );
  assert.deepEqual(
    evalX('x := json.filter({"s": {"a", "b", "c"}}, {"s/a", "s/c"})'),
    { s: ['a', 'c'] },
  );
});

test('json.filter handles RFC 6901 escapes, leading slashes, empty paths, and non-string keys', () => {
  assert.deepEqual(
    evalX('x := json.filter({"a/b": {"~c": 1, "~1": 2}, "": 3}, {"/a~1b/~0c", "//a~1b/~01", "/"})'),
    { '': 3, 'a/b': { '~1': 2, '~c': 1 } },
  );
  assert.deepEqual(evalX('x := json.filter({"a": 1}, {""})'), {});
  assert.deepEqual(evalX('x := json.filter({"a": 1}, [[]])'), {});
  assert.deepEqual(evalX('x := json.filter({1: {"k": 2, "z": 3}}, [[1, "k"]])'), { 1: { k: 2 } });
});

test('json.filter raises OPA eval_type_error messages in strict mode', () => {
  assert.throws(
    () => rego({ query: 'x := json.filter(input.v, ["a"])', input: '{"v":123}', strict: true }),
    (err) => err.code === 'eval_type_error' && err.message === 'json.filter: operand 1 must be object but got number',
  );
  assert.throws(
    () => rego({ query: 'x := json.filter({}, input.v)', input: '{"v":"a"}', strict: true }),
    (err) => err.code === 'eval_type_error' && err.message === 'json.filter: operand 2 must be one of {set, array} but got string',
  );
  assert.throws(
    () => rego({ query: 'x := json.filter({}, input.v)', input: '{"v":["a",42]}', strict: true }),
    (err) => err.code === 'eval_type_error'
      && err.message === 'json.filter: operand 2 must be one of {set, array} containing string paths or array of path segments but got number',
  );
});
