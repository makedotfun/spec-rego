// L043-count: count over arrays, objects, sets and strings (code points). Its row is in DESIGN.md "Leaves".
// Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (query, options = {}) =>
  JSON.parse(rego({ query, ...options })).map((row) => row.bindings?.x);

test('arrays, objects and sets count their top level only', () => {
  assert.deepEqual(bound('x := count([])'), [0]);
  assert.deepEqual(bound('x := count([1, 2, 3])'), [3]);
  assert.deepEqual(bound('x := count([[1, 2], [3]])'), [2]);
  assert.deepEqual(bound('x := count({})'), [0]);
  assert.deepEqual(bound('x := count({"a": {"b": 1}, "c": 2})'), [2]);
  assert.deepEqual(bound('x := count(set())'), [0]);
  assert.deepEqual(bound('x := count({1, 2, 3})'), [3]);
  assert.deepEqual(bound('x := count({1, 1.0, 2})'), [2]);
  assert.deepEqual(bound('x := count({{1, 2}, {2, 1}})'), [1]);
  assert.deepEqual(bound('x := count(input.xs)', { input: '{"xs":[1,2,3,4]}' }), [4]);
  assert.deepEqual(bound('x := count(data.o)', { data: '{"o":{"a":1,"b":2}}' }), [2]);
  const big = JSON.stringify({ o: Object.fromEntries(Array.from({ length: 1000 }, (_, i) => [`k${i}`, i])) });
  assert.deepEqual(bound('x := count(input.o)', { input: big }), [1000]);
});

test('strings count Unicode code points, not UTF-16 units or graphemes', () => {
  assert.deepEqual(bound('x := count("")'), [0]);
  assert.deepEqual(bound('x := count("abcde")'), [5]);
  assert.deepEqual(bound('x := count("åäö")'), [3]);
  assert.deepEqual(bound('x := count("😀")'), [1]);
  assert.deepEqual(bound('x := count("😀a")'), [2]);
  assert.deepEqual(bound('x := count("日本語")'), [3]);
  assert.deepEqual(bound('x := count("héllo")'), [5]);
  assert.deepEqual(bound('x := count("e\\u0301")'), [2]);
  assert.deepEqual(bound('x := count("🇨🇳")'), [2]);
});

test('the output argument form binds the count', () => {
  assert.deepEqual(bound('count([1, 2, 3], x)'), [3]);
  assert.deepEqual(bound('count("😀a", x)'), [2]);
  assert.deepEqual(bound('count({1, 2}, 2); x := true'), [true]);
  assert.deepEqual(bound('count([1], 2); x := true'), []);
});

test('other types throw the operand error in strict mode', () => {
  for (const [value, type] of [['null', 'null'], ['true', 'boolean'], ['5', 'number']]) {
    assert.throws(
      () => rego({ query: 'x := count(input.foo)', input: `{"foo":${value}}`, strict: true }),
      (err) => err.name === 'RegoError'
        && err.code === 'eval_type_error'
        && err.message.includes(
          `count: operand 1 must be one of {array, object, set, string} but got ${type}`),
    );
  }
});

test('other types and undefined arguments are undefined without strict mode', () => {
  assert.deepEqual(bound('x := count(input.foo)', { input: '{"foo":null}' }), []);
  assert.deepEqual(bound('x := count(input.foo)', { input: '{"foo":true}' }), []);
  assert.deepEqual(bound('x := count(input.foo)', { input: '{"foo":5}' }), []);
  assert.deepEqual(bound('x := count(input.missing)', { input: '{}' }), []);
});
