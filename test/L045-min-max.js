// L045-min-max: max, min over arrays and sets, in OPA's total order.
// Expected outcomes are OPA v1.23.0's, including undefined on empty and its
// operand error in strict mode.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bindings = (query, extra = {}) => JSON.parse(rego({ query, ...extra }))[0]?.bindings;

test('max and min over arrays and sets', () => {
  assert.deepEqual(bindings('x := max([1, 3, 2])'), { x: 3 });
  assert.deepEqual(bindings('x := min([1, 3, 2])'), { x: 1 });
  assert.deepEqual(bindings('x := max({1, 3, 2})'), { x: 3 });
  assert.deepEqual(bindings('x := min({"b", "a"})'), { x: 'a' });
  assert.deepEqual(bindings('max([1, 2], x)'), { x: 2 });
});

test('the order is OPA total order across types', () => {
  assert.deepEqual(bindings('x := max([null, false, -5])'), { x: -5 });
  assert.deepEqual(bindings('x := min(["a", 9, true])'), { x: true });
  assert.deepEqual(bindings('x := min([true, false])'), { x: false });
});

test('empty array or set is undefined, even strict', () => {
  assert.equal(rego({ query: 'x := max([])' }), '[]');
  assert.equal(rego({ query: 'x := min(set())' }), '[]');
  assert.equal(rego({ query: 'x := max([])', strict: true }), '[]');
});

test('a wrong operand is undefined, and an eval_type_error when strict', () => {
  assert.equal(rego({ query: 'x := max({"a": 1})' }), '[]');
  for (const [name, term, type] of [['max', '{"a": 1}', 'object'], ['min', '"abc"', 'string']]) {
    assert.throws(() => rego({ query: `x := ${name}(${term})`, strict: true }), (err) => {
      assert.deepEqual(
        [err.name, err.code, err.message],
        ['RegoError', 'eval_type_error',
          `${name}: operand 1 must be one of {array, set} but got ${type}`],
      );
      return true;
    });
  }
});
