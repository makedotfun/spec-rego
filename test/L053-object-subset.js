// L053-object-subset: object.subset. Expected outcomes are OPA v1.23.0's (v1/topdown/subset.go), quirks included.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

// The JSON text of `x := <expr>`'s value, or undefined when the query is undefined.
const valueOf = (expr, input) => {
  const out = rego({ query: `x := ${expr}`, input });
  const m = /^\[\{"bindings":\{"x":(.*)\},"expressions":/.exec(out);
  return m === null ? undefined : m[1];
};
const is = (expr, expected, input) => assert.equal(valueOf(expr, input), expected, expr);

test('objects, recursively', () => {
  is('object.subset({"a": 5, "b": 7}, {"a": 5})', 'true');
  is('object.subset({"a": 5}, {"a": 5, "b": 7})', 'false');
  is('object.subset({"a": 5, "b": 7}, {"a": 5, "b": 10})', 'false');
  is('object.subset({"a": {"x": 1, "y": 2}}, {"a": {"x": 1}})', 'true');
  is('object.subset({"a": {"x": 1}}, {"a": {"x": 1, "y": 2}})', 'false');
  is('object.subset({"a": 1}, {})', 'true');
  is('object.subset({}, {})', 'true');
  is('object.subset({}, {"a": 1})', 'false');
  // Keys of any type, numbers by value.
  is('object.subset({1: "a", [2]: "b"}, {1.0: "a"})', 'true');
  is('object.subset({"a": 1.0}, {"a": 1})', 'true');
});

test('nested sets and arrays under a shared key', () => {
  is('object.subset({"a": {1, 2, 3}}, {"a": {3, 1}})', 'true');
  is('object.subset({"a": {1, 2}}, {"a": {1, 3}})', 'false');
  is('object.subset({"a": [1, 2, 3, 4]}, {"a": [2, 3]})', 'true');
  is('object.subset({"a": [1, 2, 3, 4]}, {"a": [2, 4]})', 'false');
  // A nested array against a nested set does not recurse: unlike types are unequal.
  is('object.subset({"a": [1, 2]}, {"a": {1}})', 'false');
  is('object.subset({"a": {1, 2}}, {"a": [1]})', 'false');
  is('object.subset({"a": {"b": [1, 2, 3]}}, {"a": {"b": [2]}})', 'true');
});

test('sets, without recursing into elements', () => {
  is('object.subset({1, 2, 3}, {3, 2})', 'true');
  is('object.subset({1, 2, 3}, {2, 4})', 'false');
  is('object.subset({1, {"a", "b", "c"}}, {{"a", "b", "c"}})', 'true');
  is('object.subset({1, {"a", "b", "c"}}, {{"a", "b"}})', 'false');
  is('object.subset({1}, set())', 'true');
  is('object.subset(set(), set())', 'true');
  is('object.subset(set(), {1})', 'false');
});

test('arrays: sub appears contiguously, in order', () => {
  is('object.subset([1, 2, 3, 4, 5, 6], [3, 4, 5])', 'true');
  is('object.subset([1, 2, 3, 4, 5, 6], [4, 5, 6, 8])', 'false');
  is('object.subset([1, 1, 2], [1, 2])', 'true');
  is('object.subset([1, 2, 1, 2, 3], [1, 2, 3])', 'true');
  is('object.subset([1, 2], [])', 'true');
  is('object.subset([], [])', 'true');
  is('object.subset([], [1])', 'false');
  // Elements compare by equality only, never by subset.
  is('object.subset([[1, 2, 3]], [[1, 2]])', 'false');
  is('object.subset([{"a": 1, "b": 2}], [{"a": 1}])', 'false');
});

test('an array super against a set sub, as OPA v1.23.0 counts it', () => {
  is('object.subset([1, 2, 3, 4], {4, 2})', 'true');
  is('object.subset([1, 2, 3, 4], {4, 9})', 'false');
  // Repeats in super are counted each time, so one can stand in for a missing element.
  is('object.subset([1, 1], {1, 2})', 'true');
  is('object.subset([1, 1, 1], {1, 2, 3})', 'true');
  is('object.subset([1], set())', 'true');
  is('object.subset([], set())', 'false');
});

test('unlike operand types are the operand error', () => {
  const message = 'object.subset: both arguments object.subset must be of the same type or array and set';
  for (const expr of [
    'object.subset({1, 2}, [1])',
    'object.subset({"a": 1}, {1})',
    'object.subset({1}, {"a": 1})',
    'object.subset([1], {"a": 1})',
    'object.subset({"a": 1}, [1])',
    'object.subset(input, input)',
    'object.subset(input, {"a": 1})',
  ]) {
    assert.throws(() => rego({ query: `x := ${expr}`, input: '1', strict: true }), (err) => {
      assert.equal(err.code, 'eval_type_error', expr);
      assert.equal(err.message, message, expr);
      return true;
    });
    // Not strict, the call is simply undefined.
    assert.equal(valueOf(expr, '1'), undefined, expr);
  }
});
