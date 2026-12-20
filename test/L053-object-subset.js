// L053-object-subset: object.subset over objects, sets and arrays. Expected outcomes are OPA v1.23.0's
// (topdown/subset.go), including its array-and-set counting.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const valueOf = (expr) => {
  const out = rego({ query: `x := ${expr}` });
  const m = /^\[\{"bindings":\{"x":(.*)\},"expressions":/.exec(out);
  return m === null ? undefined : m[1];
};
const is = (expr, expected) => assert.equal(valueOf(expr), expected, expr);

test('objects recurse into objects, sets and arrays', () => {
  is('object.subset({"a": 5, "b": 7}, {"a": 5})', 'true');
  is('object.subset({"a": 5}, {"a": 5, "b": 7})', 'false');
  is('object.subset({"a": 5}, {"a": 6})', 'false');
  is('object.subset({"n": {"x": 1, "y": 2}}, {"n": {"x": 1}})', 'true');
  is('object.subset({"n": {1, 2, 3}}, {"n": {3, 1}})', 'true');
  is('object.subset({"n": [6, 7, 8, 9]}, {"n": [7, 8]})', 'true');
  is('object.subset({"n": [6, 7, 8]}, {"n": {6, 7}})', 'false');
  is('object.subset({"a": 1}, {})', 'true');
  is('object.subset({}, {})', 'true');
});

test('sets compare elements whole, without recursion', () => {
  is('object.subset({1, 2, 3}, {3, 2})', 'true');
  is('object.subset({1, 2, 3}, {4})', 'false');
  is('object.subset({{1, 2, 3}}, {{1, 2}})', 'false');
  is('object.subset({1}, set())', 'true');
});

test('arrays need one contiguous run', () => {
  is('object.subset([1, 2, 3, 4], [2, 3])', 'true');
  is('object.subset([1, 2, 3, 4], [2, 4])', 'false');
  is('object.subset([1, 1, 2], [1, 2])', 'true');
  is('object.subset([1, 2], [])', 'true');
  is('object.subset([], [1])', 'false');
});

test('an array and a set, counted as OPA counts', () => {
  is('object.subset([1, 2, 3], {3, 1})', 'true');
  is('object.subset([1, 2, 3], {4})', 'false');
  is('object.subset([1, 1], {1, 2})', 'true');
  is('object.subset([1], set())', 'true');
  is('object.subset([], set())', 'false');
});

test('anything else is the operand error, undefined unless strict', () => {
  is('object.subset({1, 2}, [1])', undefined);
  is('object.subset({"a": 1}, {1})', undefined);
  assert.throws(() => rego({ query: 'x := object.subset({1}, [1])', strict: true }), (err) => {
    assert.equal(err.code, 'eval_type_error');
    assert.equal(
      err.message,
      'object.subset: both arguments object.subset must be of the same type or array and set',
    );
    return true;
  });
});
