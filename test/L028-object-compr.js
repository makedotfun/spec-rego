// L028-object-compr: object comprehensions and their key conflict. Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (modules, query = 'data.test.p = x', extra = {}) =>
  JSON.parse(rego({ modules, query, ...extra })).map((row) => row.bindings?.x);
const mod = (body) => [`package test\n\n${body}\n`];

test('one entry per body solution', () => {
  assert.deepEqual(run(mod('p := {k: v | v := input.obj[k]}'), 'data.test.p = x', { input: '{"obj":{"a":1,"b":2}}' }), [{ a: 1, b: 2 }]);
  assert.deepEqual(run(mod('p := {"a": 1 | false}')), [{}]);
});

test('one key with two values conflicts; the same value again does not', () => {
  assert.deepEqual(run(mod('p := {"a": 1 | _ := input.a[_]}'), 'data.test.p = x', { input: '{"a":[1,2]}' }), [{ a: 1 }]);
  assert.throws(
    () => rego({ modules: mod('p := {"a": x | x := input.a[_]}'), query: 'data.test.p = x', input: '{"a":[1,2]}' }),
    (err) => err.code === 'eval_conflict_error' && err.message === 'object keys must be unique',
  );
});
