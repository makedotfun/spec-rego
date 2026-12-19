// L048-array-reverse-flatten: array.reverse, array.flatten (DESIGN.md "Leaves"). Expected outcomes are
// OPA v1.23.0's: reverse returns a new array in reverse order, flatten splices array elements exactly one
// level deep, and a wrong operand is an eval_type_error that strict mode raises and non-strict mode leaves
// undefined.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings?.x);

test('array.reverse reverses without touching the operand', () => {
  assert.deepEqual(bound('x := array.reverse([1, 2, 3])'), [[3, 2, 1]]);
  assert.deepEqual(bound('x := array.reverse([])'), [[]]);
  assert.deepEqual(bound('x := array.reverse([1])'), [[1]]);
  assert.deepEqual(bound('x := array.reverse([[1], [2, 3]])'), [[[2, 3], [1]]]);
});

test('array.flatten splices exactly one level', () => {
  assert.deepEqual(bound('x := array.flatten([])'), [[]]);
  assert.deepEqual(bound('x := array.flatten([[1, 2], [3, 4, 5]])'), [[1, 2, 3, 4, 5]]);
  assert.deepEqual(bound('x := array.flatten([[[1]], [[2, 3], []], [[4, 5]]])'), [[[1], [2, 3], [], [4, 5]]]);
  assert.deepEqual(bound('x := array.flatten([1, [2, "string"], 3, [{"a": "b"}, 4.5], 6, [[7, 8]]])'),
    [[1, 2, 'string', 3, { a: 'b' }, 4.5, 6, [7, 8]]]);
});

test('a wrong operand errors strictly and is undefined otherwise', () => {
  const cases = [
    ['x := array.reverse(input.b)', 'array.reverse: operand 1 must be array but got object'],
    ['x := array.flatten(input.n)', 'array.flatten: operand 1 must be array but got number'],
  ];
  for (const [query, message] of cases) {
    const input = '{"b":{"v1":"hello"},"n":5}';
    assert.deepEqual(bound(query, { input }), []);
    assert.throws(() => rego({ query, input, strict: true }), {
      name: 'RegoError',
      code: 'eval_type_error',
      message,
    });
  }
});
