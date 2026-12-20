// L054-types: is_array, is_boolean, is_null, is_number, is_object, is_set, is_string, type_name
// (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's: each is_* is true exactly for its own
// type and false (never an error, strict or not) for every other; type_name names the type.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, opts = {}) => JSON.parse(rego({ modules: [], query, ...opts }));

const VALUES = [
  ['null', 'null'],
  ['true', 'boolean'],
  ['42.5', 'number'],
  ['"s"', 'string'],
  ['[1]', 'array'],
  ['{"a": 1}', 'object'],
  ['{1, 2}', 'set'],
];

test('type_name of every type', () => {
  for (const [value, name] of VALUES) {
    assert.deepEqual(run(`type_name(${value}) = x`)[0].bindings, { x: name });
  }
});

test('each is_* holds for its own type only', () => {
  for (const [value, name] of VALUES) {
    for (const other of ['array', 'boolean', 'null', 'number', 'object', 'set', 'string']) {
      const rows = run(`is_${other}(${value}) = x`, { strict: true });
      assert.deepEqual(rows[0].bindings, { x: other === name }, `is_${other}(${value})`);
    }
  }
});
