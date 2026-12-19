// L048-array-reverse-flatten: array.reverse, array.flatten. Its row is in DESIGN.md "Leaves".
// Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (query, options = {}) =>
  JSON.parse(rego({ query, ...options })).map((row) => row.bindings?.x);

test('array.reverse answers the elements in the opposite order', () => {
  assert.deepEqual(bound('x := array.reverse([])'), [[]]);
  assert.deepEqual(bound('x := array.reverse([1])'), [[1]]);
  assert.deepEqual(bound('x := array.reverse([1, 2, 3])'), [[3, 2, 1]]);
  assert.deepEqual(bound('x := array.reverse(["a", null, true, [1], {"k": 2}])'),
    [[{ k: 2 }, [1], true, null, 'a']]);
  assert.deepEqual(bound('x := array.reverse(input.xs)', { input: '{"xs":[[1,2],[3]]}' }), [[[3], [1, 2]]]);
  assert.deepEqual(bound('array.reverse([1, 2], x)'), [[2, 1]]);
  assert.deepEqual(bound('array.reverse(array.reverse([1, 2, 3])) = [1, 2, 3]; x := true'), [true]);
});

test('array.flatten splices nested arrays exactly one level deep', () => {
  assert.deepEqual(bound('x := array.flatten([])'), [[]]);
  assert.deepEqual(bound('x := array.flatten([1, 2, 3])'), [[1, 2, 3]]);
  assert.deepEqual(bound('x := array.flatten([[1, 2], [3, 4], [5]])'), [[1, 2, 3, 4, 5]]);
  assert.deepEqual(bound('x := array.flatten([1, [2, [3]], 4])'), [[1, 2, [3], 4]]);
  assert.deepEqual(bound('x := array.flatten([[], [[]], []])'), [[[]]]);
  assert.deepEqual(bound('x := array.flatten([[1, [2]], "s", [3, {"a": "b"}], null, [{1, 2}]])'),
    [[1, [2], 's', 3, { a: 'b' }, null, [1, 2]]]);
  assert.deepEqual(bound('array.flatten([[1], 2], x)'), [[1, 2]]);
});

test('other types throw the operand error in strict mode', () => {
  for (const name of ['array.reverse', 'array.flatten']) {
    for (const [value, type] of [['42', 'number'], ['"s"', 'string'], ['{"a":1}', 'object'],
      ['null', 'null'], ['true', 'boolean']]) {
      assert.throws(
        () => rego({ query: `x := ${name}(input.foo)`, input: `{"foo":${value}}`, strict: true }),
        (err) => err.name === 'RegoError'
          && err.code === 'eval_type_error'
          && err.message.includes(`${name}: operand 1 must be array but got ${type}`),
        `${name}(${value})`,
      );
    }
  }
});

test('other types and undefined arguments are undefined without strict mode', () => {
  assert.deepEqual(bound('x := array.reverse(input.foo)', { input: '{"foo":{"a":1}}' }), []);
  assert.deepEqual(bound('x := array.flatten(input.foo)', { input: '{"foo":42}' }), []);
  assert.deepEqual(bound('x := array.reverse(input.missing)', { input: '{}' }), []);
  assert.deepEqual(bound('x := array.flatten(input.missing)', { input: '{}', strict: true }), []);
});
