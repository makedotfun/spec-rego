// L046-sort: sort over arrays and sets, in OPA's total order, and its operand error.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const value = (query) => JSON.parse(rego({ query }))[0].expressions[0].value;

test('numbers, strings and mixed types sort in the total order', () => {
  assert.deepEqual(value('sort([3, 1, 2])'), [1, 2, 3]);
  assert.deepEqual(value('sort(["b", "a", "c"])'), ['a', 'b', 'c']);
  assert.deepEqual(
    value('sort([{1}, {"a": 1}, [1], "a", 1, true, false, null])'),
    [null, false, true, 1, 'a', [1], { a: 1 }, [1]],
  );
  assert.deepEqual(value('sort([])'), []);
  assert.deepEqual(value('sort([2, 2, 1])'), [1, 2, 2]);
});

test('a set sorts to the array of its elements', () => {
  assert.deepEqual(value('sort({3, 1, 2})'), [1, 2, 3]);
  assert.deepEqual(value('sort(set())'), []);
  assert.deepEqual(value('sort({[2], [1]})'), [[1], [2]]);
});

test('a wrong operand is OPA\u2019s type error, strict or not', () => {
  assert.deepEqual(JSON.parse(rego({ query: 'x := sort(input)', input: '"abc"' })), []);
  assert.throws(
    () => rego({ query: 'x := sort(input)', input: '"abc"', strict: true }),
    (err) => err.code === 'eval_type_error'
      && err.message === 'sort: operand 1 must be one of {array, set} but got string',
  );
  assert.throws(
    () => rego({ query: 'x := sort(input)', input: '{"a": 1}', strict: true }),
    (err) => err.message === 'sort: operand 1 must be one of {array, set} but got object',
  );
});
