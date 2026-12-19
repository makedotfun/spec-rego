// L054-types: is_array, is_boolean, is_null, is_number, is_object, is_set, is_string, type_name.
// Expected outcomes are OPA v1.23.0's: every operand type answers, none throws.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bindings = (query, extra = {}) => JSON.parse(rego({ query, ...extra }))[0]?.bindings;

test('type_name names every Rego type', () => {
  const cases = [
    ['null', 'null'],
    ['true', 'boolean'],
    ['false', 'boolean'],
    ['-42.0', 'number'],
    ['"hello"', 'string'],
    ['[1, 2]', 'array'],
    ['{"a": 1}', 'object'],
    ['{1, 2}', 'set'],
    ['set()', 'set'],
  ];
  for (const [term, name] of cases) {
    assert.deepEqual(bindings(`x := type_name(${term})`), { x: name }, term);
  }
});

test('each is_ builtin binds false for other types instead of failing', () => {
  assert.deepEqual(bindings('is_number(100.1, x)'), { x: true });
  assert.deepEqual(bindings('is_number(null, x)'), { x: false });
  assert.deepEqual(bindings('is_string("OPA", x)'), { x: true });
  assert.deepEqual(bindings('is_string(false, x)'), { x: false });
  assert.deepEqual(bindings('is_boolean(false, x)'), { x: true });
  assert.deepEqual(bindings('is_array([1, 2, 3], x)'), { x: true });
  assert.deepEqual(bindings('is_object({"a": 1}, x)'), { x: true });
  assert.deepEqual(bindings('is_object({1, 2}, x)'), { x: false });
  assert.deepEqual(bindings('is_set({1, 2}, x)'), { x: true });
  assert.deepEqual(bindings('is_set({"a": 1}, x)'), { x: false });
  assert.deepEqual(bindings('is_null(null, x)'), { x: true });
  assert.deepEqual(bindings('is_null(false, x)'), { x: false });
});

test('a bare is_ builtin holds only for its own type', () => {
  assert.notEqual(rego({ query: 'is_array([1])' }), '[]');
  assert.equal(rego({ query: 'is_array("not an array")' }), '[]');
  assert.equal(rego({ query: 'is_number(null)', strict: true }), '[]');
});
