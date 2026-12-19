// L054-types: is_array, is_boolean, is_null, is_number, is_object, is_set, is_string, type_name (DESIGN.md
// "Leaves"). Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const value = (query, extra = {}) => JSON.parse(rego({ query, ...extra }))[0]?.bindings.x;

test('type_name names every type', () => {
  assert.equal(value('x := type_name(null)'), 'null');
  assert.equal(value('x := type_name(true)'), 'boolean');
  assert.equal(value('x := type_name(1.5)'), 'number');
  assert.equal(value('x := type_name("s")'), 'string');
  assert.equal(value('x := type_name([1])'), 'array');
  assert.equal(value('x := type_name({"a": 1})'), 'object');
  assert.equal(value('x := type_name({1})'), 'set');
  assert.equal(value('x := type_name(set())'), 'set');
  assert.equal(value('x := type_name({})'), 'object');
});

test('each is_* is true only of its own type, false rather than undefined otherwise', () => {
  const values = ['null', 'false', '0', '"s"', '[]', '{}', 'set()'];
  const names = ['is_null', 'is_boolean', 'is_number', 'is_string', 'is_array', 'is_object', 'is_set'];
  for (const [i, name] of names.entries()) {
    for (const [j, v] of values.entries()) assert.equal(value(`x := ${name}(${v})`), i === j, `${name}(${v})`);
  }
});

test('the output-argument form binds, and a false result still binds', () => {
  assert.equal(value('is_number("s", x)'), false);
  assert.equal(value('type_name([1], x)'), 'array');
  assert.deepEqual(JSON.parse(rego({ query: 'x := [y | y := [1, "a"][_]; is_string(y)]' }))[0].bindings.x, ['a']);
});
