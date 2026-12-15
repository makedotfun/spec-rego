// L044-sum-product: sum, product (DESIGN.md "Leaves"). Integer elements accumulate exactly on big.Ints;
// anything else goes through OPA's big.Float accumulator (64 bits for sum, 53 for product).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const value = (expr) => JSON.parse(rego({ modules: [], query: `x := ${expr}` }))[0].bindings.x;

test('sum and product over arrays and sets', () => {
  assert.equal(value('sum([1, 2, 3, 4])'), 10);
  assert.equal(value('sum({1, 2, 3, 4})'), 10);
  assert.equal(value('product([1, 2, 3, 4])'), 24);
  assert.equal(value('product({1, 2, 3, 4})'), 24);
  assert.equal(value('sum([])'), 0);
  assert.equal(value('product([])'), 1);
  assert.equal(value('sum(set())'), 0);
  assert.equal(value('product(set())'), 1);
  assert.equal(value('sum([-1, 1])'), 0);
});

test('integer elements accumulate exactly, however large', () => {
  assert.equal(value('sum([49649733057, 1])'), 49649733058);
  assert.equal(
    rego({ modules: [], query: 'x := sum([18446744073709551617, 1])' }).includes('18446744073709551618'),
    true,
  );
  assert.equal(
    rego({ modules: [], query: 'x := product([18446744073709551617, 2])' }).includes('36893488147419103234'),
    true,
  );
  assert.equal(value('sum([1e3, 2.0])'), 1002);
});

test('non-integer elements go through the float accumulator', () => {
  assert.equal(value('sum([1.5, 2.25])'), 3.75);
  assert.equal(value('product([1.5, 2])'), 3);
  assert.equal(value('sum([0.1, 0.2])'), 0.3);
  assert.equal(value('product([0.1, 0.2])'), 0.02);
});

test('wrong operand and element types are the operand type errors in strict mode', () => {
  assert.throws(
    () => rego({ modules: [], query: 'x := sum(input)', input: '"a"', strict: true }),
    (err) => err.code === 'eval_type_error' && err.message === 'sum: operand 1 must be one of {set, array} but got string',
  );
  assert.throws(
    () => rego({ modules: [], query: 'x := product([1, input])', input: '"a"', strict: true }),
    (err) =>
      err.code === 'eval_type_error' &&
      err.message === 'product: operand 1 must be array of numbers but got array containing string',
  );
  assert.equal(rego({ modules: [], query: 'x := sum(input)', input: '"a"' }), '[]');
});
