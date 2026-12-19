// L048-array-reverse-flatten: array.reverse and array.flatten.
// Expected outcomes are OPA v1.23.0's, including its operand errors in strict mode.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bindings = (query, extra = {}) => JSON.parse(rego({ query, ...extra }))[0]?.bindings;

test('array.reverse reverses the elements', () => {
  assert.deepEqual(bindings('x := array.reverse([1, "a", null])'), { x: [null, 'a', 1] });
  assert.deepEqual(bindings('x := array.reverse([])'), { x: [] });
  assert.deepEqual(bindings('array.reverse([1, 2], x)'), { x: [2, 1] });
});

test('array.flatten opens nested arrays, however deep', () => {
  assert.deepEqual(
    bindings('x := array.flatten([1, [2, [3, []], 4], [], [[5]]])'),
    { x: [1, 2, 3, 4, 5] },
  );
  assert.deepEqual(bindings('x := array.flatten([])'), { x: [] });
  assert.deepEqual(bindings('x := array.flatten([[], [[]]])'), { x: [] });
});

test('array.flatten leaves objects and sets as single elements', () => {
  assert.deepEqual(
    bindings('x := array.flatten([[{"a": 1}], [{1, 2}]])'),
    { x: [{ a: 1 }, [1, 2]] },
  );
});

test('a wrong operand is undefined, and an eval_type_error when strict', () => {
  assert.equal(rego({ query: 'x := array.reverse({1, 2})' }), '[]');
  for (const [name, term, type] of [
    ['array.reverse', '{1, 2}', 'set'],
    ['array.flatten', '"abc"', 'string'],
  ]) {
    assert.throws(() => rego({ query: `x := ${name}(${term})`, strict: true }), (err) => {
      assert.deepEqual(
        [err.name, err.code, err.message],
        ['RegoError', 'eval_type_error',
          `${name}: operand 1 must be array but got ${type}`],
      );
      return true;
    });
  }
});
