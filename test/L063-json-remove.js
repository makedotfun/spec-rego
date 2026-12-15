// L063-json-remove: json.remove (DESIGN.md "Leaves").

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const value = (expr) => JSON.parse(rego({ modules: [], query: `x := ${expr}` }))[0].bindings.x;

test('removes nested, shared and conflicting paths', () => {
  assert.deepEqual(value('json.remove({"a": {"b": {"c": 7, "d": 8}}, "e": 9}, {"a/b/c", "e"})'), { a: { b: { d: 8 } } });
  assert.deepEqual(value('json.remove({"a": {"b": 7}, "c": 1}, {"a", "a/b"})'), { c: 1 });
  assert.deepEqual(value('json.remove({"a": {"b": 7}, "c": 1}, {"a/b", "c"})'), { a: {} });
  assert.deepEqual(value('json.remove({"a": 7}, set())'), { a: 7 });
  assert.deepEqual(value('json.remove({}, {"a/b"})'), {});
  assert.deepEqual(value('json.remove({"a": {"b": 7}}, {"a/x", "z"})'), { a: { b: 7 } });
});

test('array indices close ranks; segment arrays and numeric keys work', () => {
  assert.deepEqual(value('json.remove({"a": [{"b": 7, "c": 8}, {"d": 9}]}, {"a/0/b", "a/1"})'), { a: [{ c: 8 }] });
  assert.deepEqual(value('json.remove({"a": [1, 2, 3]}, {["a", 0], ["a", 2]})'), { a: [2] });
  assert.deepEqual(value('json.remove({"1": {"x": 1, "y": 2}}, {"1/x"})'), { 1: { y: 2 } });
});

test('operand errors are OPA type errors', () => {
  const bad = (expr, input) => () => rego({ modules: [], query: `x := ${expr}`, input, strict: true });
  assert.throws(bad('json.remove(input.x, {"a"})', '{"x": "s"}'), /json\.remove: operand 1 must be object but got string/);
  assert.throws(bad('json.remove({}, input.x)', '{"x": "a"}'), /operand 2 must be one of \{set, array\} but got string/);
  assert.throws(bad('json.remove({}, input.x)', '{"x": [1]}'), /containing string paths or array of path segments but got number/);
});
