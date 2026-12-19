// L043-count: count over arrays, objects, sets and strings (code points).
// Expected outcomes are OPA v1.23.0's, including its operand error in strict mode.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bindings = (query, extra = {}) => JSON.parse(rego({ query, ...extra }))[0]?.bindings;

test('count over arrays, objects and sets', () => {
  assert.deepEqual(bindings('x := count([1, 2, 3, 4])'), { x: 4 });
  assert.deepEqual(bindings('x := count([])'), { x: 0 });
  assert.deepEqual(bindings('x := count({"v1": "hello", "v2": "goodbye"})'), { x: 2 });
  assert.deepEqual(bindings('x := count({})'), { x: 0 });
  assert.deepEqual(bindings('x := count({1, 2, 3, 4})'), { x: 4 });
  assert.deepEqual(bindings('x := count(set())'), { x: 0 });
  assert.deepEqual(bindings('count([1, 2], x)'), { x: 2 });
});

test('count over strings counts runes', () => {
  assert.deepEqual(bindings('x := count("abcde")'), { x: 5 });
  assert.deepEqual(bindings('x := count("")'), { x: 0 });
  assert.deepEqual(bindings('x := count("😀")'), { x: 1 });
  assert.deepEqual(bindings('x := count("😀a")'), { x: 2 });
  assert.deepEqual(bindings('x := count("日本語")'), { x: 3 });
  assert.deepEqual(bindings('x := count("héllo")'), { x: 5 });
});

test('a wrong operand is undefined, and an eval_type_error when strict', () => {
  assert.equal(rego({ query: 'x := count(null)' }), '[]');
  assert.equal(rego({ query: 'x := count(5)' }), '[]');
  for (const [term, type] of [['null', 'null'], ['5', 'number'], ['true', 'boolean']]) {
    assert.throws(() => rego({ query: `x := count(${term})`, strict: true }), (err) => {
      assert.deepEqual(
        [err.name, err.code, err.message],
        ['RegoError', 'eval_type_error',
          `count: operand 1 must be one of {array, object, set, string} but got ${type}`],
      );
      return true;
    });
  }
});
