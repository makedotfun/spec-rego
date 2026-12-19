// L043-count: count over arrays, objects, sets and strings (code points) (DESIGN.md "Leaves"). Expected
// outcomes are OPA v1.23.0's: a string counts its runes, and a wrong operand is an eval_type_error that strict
// mode raises and non-strict mode leaves undefined.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings?.x);

test('count of arrays, objects and sets', () => {
  assert.deepEqual(bound('x := count([1, 2, 3, 4])'), [4]);
  assert.deepEqual(bound('x := count([])'), [0]);
  assert.deepEqual(bound('x := count({"v1": "hello", "v2": "goodbye"})'), [2]);
  assert.deepEqual(bound('x := count({})'), [0]);
  assert.deepEqual(bound('x := count({1, 2, 2, 3})'), [3]);
  assert.deepEqual(bound('x := count(set())'), [0]);
  assert.deepEqual(bound('count([1, 2, 3], x)'), [3]);
});

test('count of a string is its code points, not UTF-16 units or graphemes', () => {
  assert.deepEqual(bound('x := count("abcde")'), [5]);
  assert.deepEqual(bound('x := count("")'), [0]);
  assert.deepEqual(bound('x := count("åäö")'), [3]);
  assert.deepEqual(bound('x := count("😀")'), [1]);
  assert.deepEqual(bound('x := count("😀a")'), [2]);
  assert.deepEqual(bound('x := count("日本語")'), [3]);
  assert.deepEqual(bound('x := count("héllo")'), [6]);
});

test('a wrong operand errors strictly and is undefined otherwise', () => {
  for (const [input, got] of [['{"foo":null}', 'null'], ['{"foo":5}', 'number'], ['{"foo":true}', 'boolean']]) {
    assert.deepEqual(bound('x := count(input.foo)', { input }), []);
    assert.throws(() => rego({ query: 'x := count(input.foo)', input, strict: true }), {
      name: 'RegoError',
      code: 'eval_type_error',
      message: `count: operand 1 must be one of {array, object, set, string} but got ${got}`,
    });
  }
  assert.deepEqual(bound('x := count(input.zzz)', { input: '{}' }), []);
});
