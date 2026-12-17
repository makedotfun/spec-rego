// L045-min-max: max and min over arrays and sets, empty as undefined, and the operand error.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const value = (query) => JSON.parse(rego({ query }))[0].expressions[0].value;

test('the extreme element, by the total order', () => {
  assert.equal(value('max([1, 4, 2])'), 4);
  assert.equal(value('min([1, 4, 2])'), 1);
  assert.equal(value('max({1, 4, 2})'), 4);
  assert.equal(value('min({"b", "a"})'), 'a');
  assert.deepEqual(value('max([1, "a", [1], null])'), [1]);
  assert.equal(value('min([1, "a", null, false])'), null);
  assert.equal(value('max([2])'), 2);
});

test('an empty operand is undefined', () => {
  assert.deepEqual(JSON.parse(rego({ query: 'x := max([])' })), []);
  assert.deepEqual(JSON.parse(rego({ query: 'x := min(set())' })), []);
  assert.deepEqual(JSON.parse(rego({ query: 'x := max([])', strict: true })), []);
});

test('a wrong operand is OPA\u2019s type error, named for the call', () => {
  assert.throws(
    () => rego({ query: 'x := max(input)', input: '"abc"', strict: true }),
    (err) => err.code === 'eval_type_error'
      && err.message === 'max: operand 1 must be one of {array, set} but got string',
  );
  assert.throws(
    () => rego({ query: 'x := min(input)', input: '1', strict: true }),
    (err) => err.message === 'min: operand 1 must be one of {array, set} but got number',
  );
});
