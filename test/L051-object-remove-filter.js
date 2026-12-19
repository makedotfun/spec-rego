// L051-object-remove-filter: object.remove, object.filter (DESIGN.md "Leaves"). Expected outcomes
// are OPA v1.23.0's: top-level keys only, keys of any type, from a set, array or object's keys.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings?.x);

test('object.remove drops the named top-level keys', () => {
  assert.deepEqual(bound('x := object.remove({"a": 1, "b": {"c": 3}}, {"a"})'), [{ b: { c: 3 } }]);
  assert.deepEqual(bound('x := object.remove({"a": 1, "b": 2, "d": 4}, ["d", "b"])'), [{ a: 1 }]);
  assert.deepEqual(bound('x := object.remove({"a": 1, "b": 2}, {"b": 1})'), [{ a: 1 }]);
  assert.deepEqual(bound('x := object.remove({"a": {"b": {"c": 2}}, "x": 123}, {"a": {"b": {"foo": "bar"}}})'),
    [{ x: 123 }]);
  assert.deepEqual(bound('x := object.remove({"a": 1}, {"z"})'), [{ a: 1 }]);
  assert.deepEqual(bound('x := object.remove({"a": 1}, set())'), [{ a: 1 }]);
  assert.deepEqual(bound('x := object.remove({}, {"a"})'), [{}]);
});

test('object.filter keeps only the named top-level keys', () => {
  assert.deepEqual(bound('x := object.filter({"a": {"b": 2}, "e": 9}, {"a"})'), [{ a: { b: 2 } }]);
  assert.deepEqual(bound('x := object.filter({"a": 1, "b": 2, "e": 9}, ["a", "e"])'), [{ a: 1, e: 9 }]);
  assert.deepEqual(bound('x := object.filter({"a": 1, "e": 9}, {"a": "foo", "e": ""})'), [{ a: 1, e: 9 }]);
  assert.deepEqual(bound('x := object.filter({"a": 7}, [])'), [{}]);
  assert.deepEqual(bound('x := object.filter({}, {"a"})'), [{}]);
  assert.deepEqual(bound('x := object.filter({"a": 1, [[7]]: 2}, {[[7]]})'), [{ '[[7]]': 2 }]);
});

test('a wrong operand errors strictly and is undefined otherwise', () => {
  const cases = [
    ['x := object.remove(input.x, {"a"})', 'object.remove: operand 1 must be object but got array'],
    ['x := object.filter({"a": 1}, input.y)',
      'object.filter: operand 2 must be one of {object, set, array} but got string'],
  ];
  for (const [query, message] of cases) {
    const input = '{"x":[],"y":"a"}';
    assert.deepEqual(bound(query, { input }), []);
    assert.throws(() => rego({ query, input, strict: true }), {
      name: 'RegoError',
      code: 'eval_type_error',
      message,
    });
  }
});
