// L046-sort: sort over arrays and sets, in OPA's total order.
// Expected outcomes are OPA v1.23.0's, including its operand error in strict mode.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bindings = (query, extra = {}) => JSON.parse(rego({ query, ...extra }))[0]?.bindings;

test('sort orders arrays, duplicates kept', () => {
  assert.deepEqual(bindings('x := sort([3, 1, 2, 1])'), { x: [1, 1, 2, 3] });
  assert.deepEqual(bindings('x := sort(["c", "a", "b"])'), { x: ['a', 'b', 'c'] });
  assert.deepEqual(bindings('x := sort([])'), { x: [] });
  assert.deepEqual(bindings('sort([2, 1], x)'), { x: [1, 2] });
});

test('sort turns a set into its sorted array', () => {
  assert.deepEqual(bindings('x := sort({3, 1, 2})'), { x: [1, 2, 3] });
  assert.deepEqual(bindings('x := sort(set())'), { x: [] });
});

test('the order is OPA total order across types', () => {
  assert.deepEqual(
    bindings('x := sort(["a", null, 1, true, false])'),
    { x: [null, false, true, 1, 'a'] },
  );
});

test('a wrong operand is undefined, and an eval_type_error when strict', () => {
  assert.equal(rego({ query: 'x := sort({"a": 1})' }), '[]');
  assert.throws(() => rego({ query: 'x := sort("abc")', strict: true }), (err) => {
    assert.deepEqual(
      [err.name, err.code, err.message],
      ['RegoError', 'eval_type_error',
        'sort: operand 1 must be one of {array, set} but got string'],
    );
    return true;
  });
});
