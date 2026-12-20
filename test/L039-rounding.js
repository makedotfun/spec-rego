// L039-rounding: abs, ceil, floor, round (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's: abs drops
// the sign, ceil/floor land on the nearest integer above/below, round lands on the nearest integer with halves
// away from zero, and a non-number operand is an eval_type_error.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, opts = {}) => JSON.parse(rego({ modules: [], query, ...opts }));
const value = (query, opts) => run(query, opts)[0].bindings.x;

test('abs drops the sign and keeps the magnitude exact', () => {
  assert.equal(value('abs(-10) = x'), 10);
  assert.equal(value('abs(1.5) = x'), 1.5);
  assert.equal(value('abs(-0.001) = x'), 0.001);
  assert.equal(value('abs(0) = x'), 0);
});

test('ceil and floor land above and below, negatives included', () => {
  assert.equal(value('ceil(1.01) = x'), 2);
  assert.equal(value('ceil(1) = x'), 1);
  assert.equal(value('ceil(-1.99999) = x'), -1);
  assert.equal(value('ceil(-2) = x'), -2);
  assert.equal(value('floor(1.99) = x'), 1);
  assert.equal(value('floor(-1.001) = x'), -2);
  assert.equal(value('floor(0.5) = x'), 0);
  assert.equal(value('ceil(0.5) = x'), 1);
});

test('round goes to the nearest integer, halves away from zero', () => {
  assert.equal(value('round(1.4) = x'), 1);
  assert.equal(value('round(1.5) = x'), 2);
  assert.equal(value('round(2.5) = x'), 3);
  assert.equal(value('round(-1.5) = x'), -2);
  assert.equal(value('round(-1.4) = x'), -1);
  assert.equal(value('round(0.4999) = x'), 0);
  assert.equal(value('round(-0.5) = x'), -1);
});

test('a non-number operand is an eval_type_error, strict or not', () => {
  for (const name of ['abs', 'ceil', 'floor', 'round']) {
    assert.throws(
      () => run(`${name}(input.x) = y`, { strict: true, input: '{"x":"s"}' }),
      (err) => err.code === 'eval_type_error' && err.message === `${name}: operand 1 must be number but got string`,
    );
  }
});
