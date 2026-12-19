// L052-object-union: object.union and object.union_n, the recursive merge (DESIGN.md "Leaves").
// Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings?.x);

test('object.union merges recursively, right wins conflicts', () => {
  assert.deepEqual(bound('x := object.union({}, {})'), [{}]);
  assert.deepEqual(bound('x := object.union({"a": 1}, {"b": 2})'), [{ a: 1, b: 2 }]);
  assert.deepEqual(bound('x := object.union({"a": 1}, {"a": 2})'), [{ a: 2 }]);
  assert.deepEqual(
    bound('x := object.union({"a": {"b": {"c": 1}, "d": 2}}, {"a": {"b": {"e": 3}}})'),
    [{ a: { b: { c: 1, e: 3 }, d: 2 } }],
  );
  assert.deepEqual(bound('x := object.union({"a": {"b": 1}}, {"a": 5})'), [{ a: 5 }]);
  assert.deepEqual(bound('x := object.union({"a": 5}, {"a": {"b": 1}})'), [{ a: { b: 1 } }]);
  assert.deepEqual(bound('x := object.union({"a": [1]}, {"a": [2]})'), [{ a: [2] }]);
  assert.deepEqual(bound('x := object.union({"a": {"b": 1}}, {"a": {}})'), [{ a: { b: 1 } }]);
});

test('object.union keys of any type match by value', () => {
  assert.deepEqual(
    bound('x := object.union({1: {"a": 1}, [1, 2]: 3}, {1.0: {"b": 2}, [1.0, 2]: 4})'),
    [{ 1: { a: 1, b: 2 }, '[1,2]': 4 }],
  );
  assert.deepEqual(bound('x := object.union({{1, 2}: "a"}, {{2, 1}: "b"})'), [{ '[1,2]': 'b' }]);
  assert.deepEqual(bound('x := object.union({null: 1, true: 2}, {null: 3})'), [{ null: 3, true: 2 }]);
});

test('object.union_n folds left, later objects win', () => {
  assert.deepEqual(bound('x := object.union_n([])'), [{}]);
  assert.deepEqual(bound('x := object.union_n([{"foo": "bar"}])'), [{ foo: 'bar' }]);
  assert.deepEqual(
    bound('x := object.union_n([{"a": {"x": 1}, "b": 1}, {"a": {"y": 2}}, {"b": 2}])'),
    [{ a: { x: 1, y: 2 }, b: 2 }],
  );
});

test('operand type errors carry OPA code and message', () => {
  const fails = (query, opts, message) => assert.throws(
    () => rego({ query, strict: true, ...opts }),
    (err) => err.name === 'RegoError' && err.code === 'eval_type_error' && err.message === message,
  );
  fails('x := object.union(input, {})', { input: '[1]' },
    'object.union: operand 1 must be object but got array');
  fails('x := object.union({}, input)', { input: '"s"' },
    'object.union: operand 2 must be object but got string');
  fails('x := object.union_n(input)', { input: '{"a": 1}' },
    'object.union_n: operand 1 must be array but got object');
  fails('x := object.union_n(input)', { input: '[{"foo": 1}, "baz"]' },
    'object.union_n: operand 1 must be array of objects but got array containing string');
});

test('output argument form binds the result', () => {
  assert.deepEqual(bound('object.union({"a": 1}, {"b": 2}, x)'), [{ a: 1, b: 2 }]);
  assert.deepEqual(bound('object.union_n([{"a": 1}], x)'), [{ a: 1 }]);
});
