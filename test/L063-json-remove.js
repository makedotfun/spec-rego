// L063-json-remove: json.remove (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (query) => JSON.parse(rego({ query })).map((row) => row.bindings?.x);

test('string paths, array paths and mixed roots', () => {
  assert.deepEqual(bound('x := json.remove({"a": {"b": {"c": 7, "d": 8}}, "e": 9}, {"a/b/c", "e"})'), [
    { a: { b: { d: 8 } } },
  ]);
  assert.deepEqual(bound('x := json.remove({"a": {"b": 7}, "c": 1}, {"a", "a/b"})'), [{ c: 1 }]);
  assert.deepEqual(bound('x := json.remove({"a": 7}, set())'), [{ a: 7 }]);
  assert.deepEqual(bound('x := json.remove({"a": {"b": 1}}, {"x/y"})'), [{ a: { b: 1 } }]);
});

test('arrays compact, sets remove by element, scalars stand', () => {
  assert.deepEqual(bound('x := json.remove({"a": [10, 20, 30]}, {"a/1"})'), [{ a: [10, 30] }]);
  assert.deepEqual(bound('x := json.remove({"a": [10, 20, 30]}, {["a", 1]})'), [{ a: [10, 20, 30] }]);
  assert.deepEqual(bound('x := json.remove({"a": {1, 2, 3}}, {["a", 1]})'), [{ a: [2, 3] }]);
  assert.deepEqual(bound('x := json.remove({"a": 5}, {"a/b"})'), [{ a: 5 }]);
  assert.deepEqual(bound('x := json.remove({"": 1, "a": 2}, {""})'), [{ '': 1, a: 2 }]);
});

test('operand errors are OPA\'s, target before paths', () => {
  const bad = (query, input) => {
    try {
      rego({ query, input, strict: true });
    } catch (err) {
      return `${err.code}: ${err.message}`;
    }
    return 'no error';
  };
  assert.equal(
    bad('x := json.remove(input.x, {"a"})', '{"x": "s"}'),
    'eval_type_error: json.remove: operand 1 must be object but got string',
  );
  assert.equal(
    bad('x := json.remove({"a": 1}, input.x)', '{"x": 5}'),
    'eval_type_error: json.remove: operand 2 must be one of {set, array} but got number',
  );
  assert.equal(
    bad('x := json.filter({"a": 1}, input.x)', '{"x": [1]}'),
    'eval_type_error: json.filter: operand 2 must be one of {set, array} containing string paths or ' +
      'array of path segments but got number',
  );
});
