// L044-sum-product: sum, product over arrays and sets of numbers (DESIGN.md "Leaves").
// Expected outcomes are OPA v1.23.0's: the identity for an empty collection, exact integer
// arithmetic, and eval_type_error operand messages (undefined unless strict).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings?.x);
const fails = (query, message, opts = {}) => {
  assert.throws(() => rego({ query, strict: true, ...opts }), (err) => {
    assert.equal(err.code, 'eval_type_error');
    assert.equal(err.message, message);
    return true;
  });
};

test('sum and product over arrays and sets', () => {
  assert.deepEqual(bound('x := sum([1, 2, 3, 4])'), [10]);
  assert.deepEqual(bound('x := sum({1, 2, 3, 4})'), [10]);
  assert.deepEqual(bound('x := product([1, 2, 3, 4])'), [24]);
  assert.deepEqual(bound('x := product({1, 2, 3, 4})'), [24]);
  assert.deepEqual(bound('x := sum([-1, 2.5, 1e3])'), [1001.5]);
  assert.deepEqual(bound('x := product([2, 0.5, -3])'), [-3]);
  assert.deepEqual(bound('x := sum([0.1, 0.2])'), [0.3]);
  assert.deepEqual(bound('x := sum([1.0, 2.0])'), [3]);
  assert.deepEqual(bound('x := product([2.0, 3.0])'), [6]);
});

test('empty collections give the identity, duplicates count as the collection holds them', () => {
  assert.deepEqual(bound('x := sum([])'), [0]);
  assert.deepEqual(bound('x := product([])'), [1]);
  assert.deepEqual(bound('x := sum(set())'), [0]);
  assert.deepEqual(bound('x := product(set())'), [1]);
  assert.deepEqual(bound('x := sum([1, 1, 2])'), [4]);
  assert.deepEqual(bound('x := product([2, 2, 2])'), [8]);
  assert.deepEqual(bound('x := sum({1, 1.0, 2})'), [3]);
  assert.deepEqual(bound('x := sum([-0])'), [0]);
  assert.deepEqual(bound('x := product([-0])'), [0]);
});

test('exact over big integers, and the float text of plus and mul', () => {
  assert.deepEqual(bound('x := sum([49649733057, 1]) == 49649733058'), [true]);
  assert.deepEqual(bound('x := sum([9007199254740993, 1]) == 9007199254740994'), [true]);
  assert.ok(rego({ query: 'x := product([12345678901234567890, 10])' })
    .includes('"x":123456789012345678900'));
  assert.ok(rego({ query: 'x := product([0.1, 0.2])' }).includes('"x":0.020000000000000000001'));
});

test('the output-argument form, rules and an undefined operand', () => {
  assert.deepEqual(bound('sum([1, 2], x)'), [3]);
  assert.deepEqual(JSON.parse(rego({ query: 'product([2, 3], 6)' })).length, 1);
  assert.deepEqual(bound('product([2, 3], 7)'), []);
  assert.deepEqual(bound('x := sum(input.missing)', { input: '{}' }), []);
  const modules = ['package test\nq contains v if { v := input.xs[_] }\np := sum(q)\nr := product(q)'];
  const ask = (query) => JSON.parse(rego({ modules, query, input: '{"xs":[3,1,2]}' }))
    .map((row) => row.bindings.x);
  assert.deepEqual(ask('data.test.p = x'), [6]);
  assert.deepEqual(ask('data.test.r = x'), [6]);
});

test('a non-collection operand is an operand type error, undefined unless strict', () => {
  for (const [xs, type] of [['"hi"', 'string'], ['{"a":1}', 'object'], ['42', 'number'],
    ['null', 'null'], ['true', 'boolean']]) {
    const input = `{"xs":${xs}}`;
    fails('x := sum(input.xs)', `sum: operand 1 must be one of {array, set} but got ${type}`, { input });
    fails('x := product(input.xs)',
      `product: operand 1 must be one of {array, set} but got ${type}`, { input });
    assert.deepEqual(bound('x := sum(input.xs)', { input }), []);
  }
});

test('a non-number element is an operand element error naming the first one met', () => {
  fails('x := sum(input.xs)',
    'sum: operand 1 must be array of numbers but got array containing string',
    { input: '{"xs":[1,"a",true]}' });
  fails('x := product(input.xs)',
    'product: operand 1 must be array of numbers but got array containing boolean',
    { input: '{"xs":[2,true,"a"]}' });
  fails('x := sum(input.xs)',
    'sum: operand 1 must be array of numbers but got array containing array',
    { input: '{"xs":[[1]]}' });
  assert.deepEqual(bound('x := sum(input.xs)', { input: '{"xs":[1,"a"]}' }), []);
  // A set is met in compare order: boolean before string, array before object.
  const modules = ['package test\nq contains v if { v := input.xs[_] }\np := sum(q)\nr := product(q)'];
  const ask = (query, input) => () => rego({ modules, query, input, strict: true });
  assert.throws(ask('data.test.p = x', '{"xs":[true,"a",1]}'),
    (err) => err.code === 'eval_type_error'
      && err.message === 'sum: operand 1 must be set of numbers but got set containing boolean');
  assert.throws(ask('data.test.r = x', '{"xs":[[1],{"a":1}]}'),
    (err) => err.code === 'eval_type_error'
      && err.message === 'product: operand 1 must be set of numbers but got set containing array');
});
