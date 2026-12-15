// L044-sum-product: sum, product. Expected outcomes are OPA v1.23.0's: the aggregates fold an array or
// set of numbers with the arithmetic leaf's addition/multiplication from the identity.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings.x);
const value = (query, opts) => run(`x = ${query}`, opts)[0];
const text = (query) => rego({ query: `x = ${query}` });
const fails = (query, message, input) => {
  assert.throws(
    () => run(`x = ${query}`, { strict: true, input: JSON.stringify({ x: input }) }),
    (err) => {
      assert.equal(err.code, 'eval_type_error');
      assert.equal(err.message, message);
      return true;
    },
  );
};

test('arrays and sets, empty collections give the identity', () => {
  assert.equal(value('sum([1, 2, 3, 4])'), 10);
  assert.equal(value('sum({1, 2, 3, 4})'), 10);
  assert.equal(value('product([1, 2, 3, 4])'), 24);
  assert.equal(value('product({1, 2, 3, 4})'), 24);
  assert.equal(value('sum([])'), 0);
  assert.equal(value('sum(set())'), 0);
  assert.equal(value('product([])'), 1);
  assert.equal(value('product(set())'), 1);
  assert.equal(value('sum([-5, 5])'), 0);
  assert.equal(value('product([-2, 3])'), -6);
  assert.equal(value('product([2, 0, 3])'), 0);
});

test('exact integers past the float and int32 ranges', () => {
  assert.equal(value('sum([49649733057, 1])'), 49649733058);
  assert.ok(text('sum([9223372036854775807, 1])').includes('9223372036854775808'));
  assert.ok(text('product([100000000000000000000, 100000000000000000000])').includes('1' + '0'.repeat(40)));
  assert.ok(text('sum([1e30, 1])').includes('1000000000000000000000000000001'));
  assert.equal(value('sum([1.0, 2.00])'), 3);
});

test('non-integers go through the 64-bit-mantissa float, in element order', () => {
  assert.equal(value('sum([0.1, 0.2])'), 0.3);
  assert.equal(value('sum([1.5, 2])'), 3.5);
  assert.equal(value('product([1.5, 4])'), 6);
  assert.equal(value('product([0.1, 0.1])'), 0.01);
  assert.equal(value('sum({1.5, 2.5})'), 4);
});

test('operand errors are OPA\u2019s words', () => {
  fails('sum(input.x)', 'sum: operand 1 must be one of {array, set} but got string', 'a');
  fails('product(input.x)', 'product: operand 1 must be one of {array, set} but got object', {});
  fails('sum(input.x)', 'sum: operand 1 must be array of numbers but got array containing string', [1, 'a']);
  fails('product(input.x)', 'product: operand 1 must be array of numbers but got array containing boolean', [true]);
  // Non-strict, a bad element leaves the call undefined rather than erroring.
  assert.deepEqual(run('x = sum(input.x)', { input: '{"x":[1,"a"]}' }), []);
});
