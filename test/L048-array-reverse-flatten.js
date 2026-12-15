// L048-array-reverse-flatten: array.reverse, array.flatten. Expected outcomes are
// OPA v1.23.0's: reverse in opposite order, flatten splicing one level only.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const rows = (query, opts = {}) => JSON.parse(rego({ query, ...opts }));
const value = (expr, opts) => rows(`x := ${expr}`, opts)[0]?.bindings?.x;
const raw = (expr, opts = {}) => rego({ query: `x := ${expr}`, ...opts });
const viaInput = (fn, x, strict = false) => raw(`${fn}(input.x)`, { input: JSON.stringify({ x }), strict });

test('array.reverse answers the elements in the opposite order', () => {
  assert.deepEqual(value('array.reverse([1, 2, 3])'), [3, 2, 1]);
  assert.deepEqual(value('array.reverse([])'), []);
  assert.deepEqual(value('array.reverse([1])'), [1]);
  assert.deepEqual(value('array.reverse([[1], "a", null, {"a": 1}, {1}])'), [[1], { a: 1 }, null, 'a', [1]]);
  assert.ok(raw('array.reverse([1.0, 2])').includes('"x":[2,1.0]'));
  assert.deepEqual(rows('array.reverse([1, 2], x)')[0].bindings, { x: [2, 1] });
  assert.equal(rows('array.reverse([1, 2], [1, 2])').length, 0);
});

test('array.flatten splices array elements, one level only', () => {
  assert.deepEqual(value('array.flatten([])'), []);
  assert.deepEqual(value('array.flatten([[1, 2], [3, 4], [5]])'), [1, 2, 3, 4, 5]);
  assert.deepEqual(value('array.flatten([1, 2, [3]])'), [1, 2, 3]);
  assert.deepEqual(value('array.flatten([[[1], [2, 3, []]], [[4, 5]]])'), [[1], [2, 3, []], [4, 5]]);
  assert.deepEqual(
    value('array.flatten([[1, 2], "string", [3, {"a": "b"}], 4.5, [6, [7, 8]]])'),
    [1, 2, 'string', 3, { a: 'b' }, 4.5, 6, [7, 8]],
  );
  assert.deepEqual(value('array.flatten([[], [[]], []])'), [[]]);
  assert.deepEqual(value('array.flatten([{1, 2}, [3]])'), [[1, 2], 3]); // a set is not spliced
  assert.ok(raw('array.flatten([[1.0], 2])').includes('"x":[1.0,2]'));
});

test('a non-array operand is the operand type error, in OPA\u2019s words', () => {
  assert.throws(
    () => viaInput('array.flatten', 42, true),
    (err) => err.code === 'eval_type_error'
      && err.message === 'array.flatten: operand 1 must be array but got number',
  );
  assert.equal(viaInput('array.flatten', 42), '[]');
  assert.throws(
    () => viaInput('array.reverse', { bar: 'baz' }, true),
    (err) => err.code === 'eval_type_error'
      && err.message === 'array.reverse: operand 1 must be array but got object',
  );
  assert.equal(viaInput('array.reverse', { bar: 'baz' }), '[]');
  for (const [fn, x, type] of [
    ['array.reverse', 'a', 'string'],
    ['array.flatten', null, 'null'],
    ['array.reverse', true, 'boolean'],
  ]) {
    assert.throws(
      () => viaInput(fn, x, true),
      (err) => err.message === `${fn}: operand 1 must be array but got ${type}`,
      fn,
    );
  }
});

test('a statically wrong operand or arity is a compile type error', () => {
  for (const query of [
    'x := array.reverse(1)',
    'x := array.flatten("a")',
    'x := array.reverse({1})',
    'x := array.flatten()',
    'x := array.reverse([1], 2, 3)',
  ]) {
    assert.throws(() => rego({ query }), (err) => err.code === 'rego_type_error', query);
  }
});
