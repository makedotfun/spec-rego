// L044-sum-product: sum, product (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's, compared as whole result JSON.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const input = '{"s":"a","n":7.2,"neg":-1,"arr":[1,2,3],"obj":{"a":1}}';
const run = (query) => rego({ query, input, strict: true });
const bound = (query) => JSON.parse(run(query)).map((row) => row.bindings?.x);
function error(query, code, message) {
  assert.throws(() => run(query), (err) => {
    assert.deepEqual([err.name, err.code, err.message], ['RegoError', code, message]);
    return true;
  }, query);
}

test('sum and product over arrays, sets and empty collections', () => {
  assert.deepEqual(bound('x := sum([1, 2, 3, 4])'), [10]);
  assert.deepEqual(bound('x := sum({1, 2, 3, 4})'), [10]);
  assert.deepEqual(bound('x := sum([])'), [0]);
  assert.deepEqual(bound('x := product([1, 2, 3, 4])'), [24]);
  assert.deepEqual(bound('x := product({1, 2, 3, 4})'), [24]);
  assert.deepEqual(bound('x := product(set())'), [1]);
  assert.deepEqual(bound('x := sum([49649733057, 1])'), [49649733058]);
  assert.equal(run('x := sum([0.1, 0.2])'),
    '[{"bindings":{"x":0.3},"expressions":[{"text":"x := sum([0.1, 0.2])","value":true}]}]');
});

test('a wrong collection or element type is the builtin type error', () => {
  error('x := sum(input.obj)', 'eval_type_error', 'sum: operand 1 must be one of {set, array} but got object');
  error('x := product([1, input.s])', 'eval_type_error',
    'product: operand 1 must be array of numbers but got array containing string');
});

test('one non-integer sends the whole collection through float accumulation', () => {
  assert.equal(run('x := sum([18446744073709551617, -18446744073709551616, 0.5])'),
    '[{"bindings":{"x":0.5},"expressions":[{"text":"x := sum([18446744073709551617, -18446744073709551616, 0.5])","value":true}]}]');
  assert.equal(run('x := sum({1e30, -1e30, 0.5})'),
    '[{"bindings":{"x":0},"expressions":[{"text":"x := sum({1e30, -1e30, 0.5})","value":true}]}]');
  assert.equal(run('x := product([-1, 0, 0.5])'),
    '[{"bindings":{"x":-0},"expressions":[{"text":"x := product([-1, 0, 0.5])","value":true}]}]');
});

test('product accumulates at 53 bits', () => {
  assert.equal(run('x := product([0.1, 0.2])'),
    '[{"bindings":{"x":0.02},"expressions":[{"text":"x := product([0.1, 0.2])","value":true}]}]');
  assert.equal(run('x := product([0.1, 0.2, 0.3, 0.4])'),
    '[{"bindings":{"x":0.0024000000000000002},"expressions":[{"text":"x := product([0.1, 0.2, 0.3, 0.4])","value":true}]}]');
});
