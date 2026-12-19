// L054-types: is_array, is_boolean, is_null, is_number, is_object, is_set, is_string, type_name (DESIGN.md
// "Leaves"). Expected outcomes are OPA v1.23.0's: every operand type is accepted, a mismatch answers false, and
// type_name answers ast.ValueName's name.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings?.x);

const VALUES = [
  ['null', 'null'],
  ['true', 'boolean'],
  ['false', 'boolean'],
  ['100', 'number'],
  ['-42.0', 'number'],
  ['1e3', 'number'],
  ['"Hello"', 'string'],
  ['[1, 2, 3]', 'array'],
  ['{"foo": 1}', 'object'],
  ['{1, 2, 3}', 'set'],
  ['set()', 'set'],
];

test('type_name names every type as OPA does', () => {
  for (const [value, name] of VALUES) assert.deepEqual(bound(`x := type_name(${value})`), [name]);
  assert.deepEqual(bound('type_name("Hello", x)'), ['string']);
});

test('each is_* holds for its own type and answers false for every other', () => {
  for (const [value, name] of VALUES) {
    for (const kind of ['array', 'boolean', 'null', 'number', 'object', 'set', 'string']) {
      assert.deepEqual(bound(`x := is_${kind}(${value})`), [kind === name]);
    }
  }
});

test('a false answer binds through an output argument; an undefined operand is undefined', () => {
  assert.deepEqual(bound('is_string(null, x)'), [false]);
  assert.deepEqual(bound('is_boolean(false, x)'), [true]);
  assert.deepEqual(bound('x := type_name(input.zzz)', { input: '{}' }), []);
  assert.deepEqual(bound('x := is_array(input.zzz)', { input: '{}', strict: true }), []);
});
