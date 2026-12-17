// L048-array-reverse-flatten: array.reverse and array.flatten, and their operand errors.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const value = (query) => JSON.parse(rego({ query }))[0].expressions[0].value;

test('reverse turns an array around', () => {
  assert.deepEqual(value('array.reverse([1, 2, 3])'), [3, 2, 1]);
  assert.deepEqual(value('array.reverse([])'), []);
  assert.deepEqual(value('array.reverse([[1], {"a": 1}])'), [{ a: 1 }, [1]]);
});

test('flatten splices nested arrays in, one level only', () => {
  assert.deepEqual(value('array.flatten([1, [2, [3, [4]]], 5])'), [1, 2, [3, [4]], 5]);
  assert.deepEqual(value('array.flatten([])'), []);
  assert.deepEqual(value('array.flatten([[], [[]]])'), [[]]);
  assert.deepEqual(
    value('array.flatten([1, [{"a": [2]}, {3}], "x"])'),
    [1, { a: [2] }, [3], 'x'],
  );
});

test('a wrong operand is OPA\u2019s type error, named for the call', () => {
  assert.throws(
    () => rego({ query: 'x := array.reverse(input)', input: '{"a": 1}', strict: true }),
    (err) => err.code === 'eval_type_error'
      && err.message === 'array.reverse: operand 1 must be array but got object',
  );
  assert.throws(
    () => rego({ query: 'x := array.flatten(input)', input: '1', strict: true }),
    (err) => err.message === 'array.flatten: operand 1 must be array but got number',
  );
  assert.deepEqual(JSON.parse(rego({ query: 'x := array.flatten(input)', input: '"ab"' })), []);
});
