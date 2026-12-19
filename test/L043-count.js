// L043-count: count over arrays, objects, sets and strings (DESIGN.md "Leaves"). A string counts by Unicode
// code points, not UTF-16 units -- the evaluator's stopgap this leaf retires counted UTF-16 units, so the
// astral tests below are the ones that separate the leaf from the stopgap.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const value = (query, extra = {}) => {
  const rows = JSON.parse(rego({ query, ...extra }));
  return rows.length === 0 ? undefined : rows[0].expressions[0].value;
};

test('arrays, objects and sets count their members', () => {
  assert.equal(value('count([1, 2, 3])'), 3);
  assert.equal(value('count([])'), 0);
  assert.equal(value('count({"a": 1, "b": 2})'), 2);
  assert.equal(value('count({1, 2, 2, 3})'), 3);
  assert.equal(value('count({})'), 0);
});

test('strings count code points', () => {
  assert.equal(value('count("hello")'), 5);
  assert.equal(value('count("")'), 0);
  assert.equal(value('count(input.x)', { input: '{"x": "a😀b"}' }), 3);
  assert.equal(value('count(input.x)', { input: '{"x": "👨‍👩‍👧‍👦"}' }), 7);
  assert.equal(value('count(input.x)', { input: '{"x": "🇹🇭"}' }), 2);
  assert.equal(value('count(input.x)', { input: '{"x": "e\\u0301"}' }), 2);
});

test('any other operand is refused in OPA words, fatal only when strict', () => {
  assert.equal(value('count(input.x)', { input: '{"x": 5}' }), undefined);
  assert.throws(
    () => rego({ query: 'count(input.x)', input: '{"x": 5}', strict: true }),
    (err) => err.code === 'eval_type_error'
      && err.message === 'count: operand 1 must be one of {array, object, set, string} but got number',
  );
  assert.throws(
    () => rego({ query: 'count(input.x)', input: '{"x": true}', strict: true }),
    (err) => err.code === 'eval_type_error'
      && err.message === 'count: operand 1 must be one of {array, object, set, string} but got boolean',
  );
});
