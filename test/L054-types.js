// L054-types: the type predicates and type_name, over every kind of Rego value.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const value = (query) => JSON.parse(rego({ query }))[0].expressions[0].value;

test('each predicate holds for its own type alone', () => {
  const samples = {
    is_array: '[1, 2]', is_boolean: 'true', is_null: 'null', is_number: '1.5',
    is_object: '{"a": 1}', is_set: '{1, 2}', is_string: '"x"',
  };
  for (const [name, sample] of Object.entries(samples)) {
    assert.equal(value(`${name}(${sample})`), true, name);
    for (const other of Object.values(samples)) {
      if (other !== sample) assert.equal(value(`${name}(${other})`), false, `${name}(${other})`);
    }
  }
  assert.equal(value('is_boolean(false)'), true);
  assert.equal(value('is_set(set())'), true);
  assert.equal(value('is_object({})'), true);
});

test('type_name names every type as OPA does', () => {
  assert.equal(value('type_name(null)'), 'null');
  assert.equal(value('type_name(false)'), 'boolean');
  assert.equal(value('type_name(1e3)'), 'number');
  assert.equal(value('type_name("s")'), 'string');
  assert.equal(value('type_name([])'), 'array');
  assert.equal(value('type_name({})'), 'object');
  assert.equal(value('type_name(set())'), 'set');
});

test('an output argument is matched, not just returned', () => {
  const rows = JSON.parse(rego({ query: 'type_name({1}, x)' }));
  assert.deepEqual(rows[0].bindings, { x: 'set' });
  assert.deepEqual(JSON.parse(rego({ query: 'is_number("1", true)' })), []);
});
