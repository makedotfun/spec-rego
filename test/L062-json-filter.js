// L062-json-filter: json.filter (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (query) => JSON.parse(rego({ query })).map((row) => row.bindings?.x);

test('string paths, array paths and mixed roots', () => {
  assert.deepEqual(bound('x := json.filter({"a": {"b": {"c": 7, "d": 8}}, "e": 9}, {"a/b/c", "e"})'), [
    { a: { b: { c: 7 } }, e: 9 },
  ]);
  assert.deepEqual(bound('x := json.filter({"a": {"b": {"c": 7, "d": 8}}, "e": 9}, {["a", "b", "c"], ["e"]})'), [
    { a: { b: { c: 7 } }, e: 9 },
  ]);
  assert.deepEqual(bound('x := json.filter({"a": {"b": 7}}, {"a", "a/b"})'), [{ a: { b: 7 } }]);
  assert.deepEqual(bound('x := json.filter({"a": 7}, set())'), [{}]);
  assert.deepEqual(bound('x := json.filter({"a": {"b": 1}}, {"x/y"})'), [{}]);
  assert.deepEqual(bound('x := json.filter({"a": {"b": 1}}, {"a/x"})'), [{ a: {} }]);
});

test('arrays compact, string segments name indices, number segments do not', () => {
  assert.deepEqual(bound('x := json.filter({"a": [10, 20, 30]}, {"a/1"})'), [{ a: [20] }]);
  assert.deepEqual(bound('x := json.filter({"a": [10, 20, 30]}, {["a", 1]})'), [{ a: [] }]);
  assert.deepEqual(bound('x := json.filter({1: "num", "1": "str"}, {"1"})'), [{ 1: 'str' }]);
  assert.deepEqual(bound('x := json.filter({1: "num", "1": "str"}, {[1]})'), [{ 1: 'num' }]);
});

test('sets filter by element, scalars reached into stand, slashes', () => {
  assert.deepEqual(bound('x := json.filter({"a": {1, 2, 3}}, {["a", 1]})'), [{ a: [1] }]);
  assert.deepEqual(bound('x := json.filter({"a": 5}, {"a/b"})'), [{ a: 5 }]);
  assert.deepEqual(bound('x := json.filter({"a": {"b": 1}}, {"/a"})'), [{ a: { b: 1 } }]);
  assert.deepEqual(bound('x := json.filter({"": 1, "a": 2}, {"/"})'), [{ '': 1 }]);
  assert.deepEqual(bound('x := json.filter({"": 1, "a": 2}, {""})'), [{}]);
  assert.deepEqual(bound('x := json.filter({"a": {"": 1, "b": 2}}, {"a/"})'), [{ a: { '': 1 } }]);
});
