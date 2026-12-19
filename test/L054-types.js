// L054-types: is_array, is_boolean, is_null, is_number, is_object, is_set, is_string, type_name. Its row is in
// DESIGN.md "Leaves". Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (query, options = {}) =>
  JSON.parse(rego({ query, ...options })).map((row) => row.bindings?.x);

const VALUES = [
  ['null', 'null'],
  ['true', 'boolean'],
  ['false', 'boolean'],
  ['0', 'number'],
  ['-42.0', 'number'],
  ['1e10', 'number'],
  ['""', 'string'],
  ['"hello"', 'string'],
  ['[]', 'array'],
  ['[1, 2]', 'array'],
  ['{}', 'object'],
  ['{"a": 1}', 'object'],
  ['set()', 'set'],
  ['{1, 2}', 'set'],
];

test('type_name names every type in OPA words', () => {
  for (const [value, name] of VALUES) {
    assert.deepEqual(bound(`x := type_name(${value})`), [name], value);
  }
  assert.deepEqual(bound('x := type_name(input.v)', { input: '{"v":{"a":[1]}}' }), ['object']);
  assert.deepEqual(bound('type_name([1], x)'), ['array']);
});

test('each is_* answers true only for its own type, never an error', () => {
  for (const name of ['array', 'boolean', 'null', 'number', 'object', 'set', 'string']) {
    for (const [value, type] of VALUES) {
      assert.deepEqual(bound(`x := is_${name}(${value})`), [type === name], `is_${name}(${value})`);
    }
  }
});

test('sets, arrays and objects are not confused', () => {
  assert.deepEqual(bound('x := is_array({1, 2})'), [false]);
  assert.deepEqual(bound('x := is_set([1, 2])'), [false]);
  assert.deepEqual(bound('x := is_object(set())'), [false]);
  assert.deepEqual(bound('x := is_set({})'), [false]);
  assert.deepEqual(bound('x := is_null(false)'), [false]);
  assert.deepEqual(bound('x := is_number("1")'), [false]);
});

test('the predicate and output argument forms agree', () => {
  assert.deepEqual(bound('is_string("x"); x := true'), [true]);
  assert.deepEqual(bound('is_string(1); x := true'), []);
  assert.deepEqual(bound('is_number(1, x)'), [true]);
  assert.deepEqual(bound('is_number("1", x)'), [false]);
  assert.deepEqual(bound('is_array([], true); x := true'), [true]);
  assert.deepEqual(bound('is_array([], false); x := true'), []);
});

test('undefined arguments are undefined, even in strict mode', () => {
  assert.deepEqual(bound('x := is_array(input.missing)', { input: '{}' }), []);
  assert.deepEqual(bound('x := type_name(input.missing)', { input: '{}', strict: true }), []);
});
