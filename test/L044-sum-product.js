// L044-sum-product: sum, product (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's: an array or a
// set of numbers folded from the identity through L038-arith's exact arithmetic, and a wrong operand or a
// non-number element is an eval_type_error that strict mode raises and non-strict mode leaves undefined.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings?.x);

test('sum and product over arrays and sets', () => {
  assert.deepEqual(bound('x := sum([1, 2, 3, 4])'), [10]);
  assert.deepEqual(bound('x := sum({1, 2, 3, 4})'), [10]);
  assert.deepEqual(bound('x := product([1, 2, 3, 4])'), [24]);
  assert.deepEqual(bound('x := product({1, 2, 3, 4})'), [24]);
  assert.deepEqual(bound('sum([1, 2, 3], x)'), [6]);
  assert.deepEqual(bound('x := sum([-5, 5, -1])'), [-1]);
  assert.deepEqual(bound('x := product([-2, 3, -1])'), [6]);
});

test('the empty collection folds to the identity', () => {
  assert.deepEqual(bound('x := sum([])'), [0]);
  assert.deepEqual(bound('x := sum(set())'), [0]);
  assert.deepEqual(bound('x := product([])'), [1]);
  assert.deepEqual(bound('x := product(set())'), [1]);
});

test('integers stay exact and fractions go through the float fold', () => {
  assert.ok(rego({ query: 'x := sum([49649733057, 1])' }).includes('"x":49649733058'));
  const big = 'x := product([12345678901234567890, 10])';
  assert.ok(rego({ query: big }).includes('"x":123456789012345678900'));
  assert.deepEqual(bound('x := sum([1.5, 2.25])'), [3.75]);
  assert.deepEqual(bound('x := sum([1.50])'), [1.5]);
  assert.deepEqual(bound('x := product([2, 0.5])'), [1]);
  assert.deepEqual(bound('x := product([1.5, 4])'), [6]);
  assert.deepEqual(bound('x := sum([0.1, 0.2])'), [0.3]);
});

test('a wrong operand errors strictly and is undefined otherwise', () => {
  const cases = [
    ['x := sum(input.v)', '{"v":"hi"}', 'sum: operand 1 must be one of {array, set} but got string'],
    ['x := product(input.v)', '{"v":{}}', 'product: operand 1 must be one of {array, set} but got object'],
    ['x := sum(input.v)', '{"v":[1,"a"]}', 'sum: operand 1 must be array of numbers but got array containing string'],
    ['x := product(input.v)', '{"v":[true]}', 'product: operand 1 must be array of numbers but got array containing boolean'],
  ];
  for (const [query, input, message] of cases) {
    assert.deepEqual(bound(query, { input }), []);
    assert.throws(() => rego({ query, input, strict: true }), { name: 'RegoError', code: 'eval_type_error', message });
  }
  assert.deepEqual(bound('x := sum(input.zzz)', { input: '{}' }), []);
});
