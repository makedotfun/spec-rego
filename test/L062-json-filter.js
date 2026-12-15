// L062-json-filter: json.filter (DESIGN.md "Leaves").

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const value = (expr) => JSON.parse(rego({ modules: [], query: `x := ${expr}` }))[0].bindings.x;

test('keeps only the named paths', () => {
  assert.deepEqual(value('json.filter({"a": {"b": {"c": 7, "d": 8}}, "e": 9}, {"a/b/c", "e"})'), { a: { b: { c: 7 } }, e: 9 });
  assert.deepEqual(value('json.filter({"a": {"b": 7}}, {"a", "a/b"})'), { a: { b: 7 } });
  assert.deepEqual(value('json.filter({"a": 7}, set())'), {});
  assert.deepEqual(value('json.filter({}, {"a/b"})'), {});
  assert.deepEqual(value('json.filter({"a": {"b": 7}}, {"a/x", "z"})'), {});
});

test('array indices close ranks; segment arrays and numeric keys work', () => {
  assert.deepEqual(value('json.filter({"a": [{"b": 7, "c": 8}, {"d": 9}]}, {"a/0/b", "a/1"})'), { a: [{ b: 7 }, { d: 9 }] });
  assert.deepEqual(value('json.filter({"a": [1, 2, 3]}, {["a", 2]})'), { a: [3] });
  assert.deepEqual(value('json.filter({"a": [{"1": ["b", "c", "d"]}]}, {"a/0/1/2"})'), { a: [{ 1: ['d'] }] });
});

test('operand errors are OPA type errors', () => {
  const bad = (expr, input) => () => rego({ modules: [], query: `x := ${expr}`, input, strict: true });
  assert.throws(bad('json.filter(input.x, {"a"})', '{"x": "s"}'), /json\.filter: operand 1 must be object but got string/);
  assert.throws(bad('json.filter({}, input.x)', '{"x": "a"}'), /operand 2 must be one of \{set, array\} but got string/);
  assert.throws(bad('json.filter({}, input.x)', '{"x": [1]}'), /containing string paths or array of path segments but got number/);
});
