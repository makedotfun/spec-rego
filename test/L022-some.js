// L022-some: `some x, y` declared locals (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (body, { input = '{"foos":[2,1,0]}' } = {}) => {
  const modules = [`package test\np := x if {\n${body}\n}`];
  return JSON.parse(rego({ modules, query: 'data.test.p = y', input })).map((row) => row.bindings.y);
};

test('a declared variable is bound by the body and read in the head', () => {
  assert.deepEqual(run('some x; x = input.foos[0]'), [2]);
});

test('several declared variables at once', () => {
  const modules = ['package test\np := [x, y, z] if { some x, y, z; x = 1; y = 2; z = 3 }'];
  const rows = JSON.parse(rego({ modules, query: 'data.test.p = y' }));
  assert.deepEqual(rows.map((row) => row.bindings.y), [[1, 2, 3]]);
});

test('a comparison binds its declared variable by iterating the ref', () => {
  assert.deepEqual(run('some x; x == input.foos[x]'), [1]);
  assert.deepEqual(run('some x; x == input.foos[x]', { input: '{"foos":["foo"]}' }), []);
  assert.deepEqual(JSON.parse(rego({ query: 'some x; x == input.foos[x]', input: '{"foos":[2,1,0]}' }))
    .map((row) => row.bindings.x), [1]);
});

test('some hands patterns over to some … in', () => {
  assert.deepEqual(run('some {"a": x} in input.items', { input: '{"items":[{"a":7}]}' }), [7]);
  assert.deepEqual(run('some k, x in input.obj', { input: '{"obj":{"a":7}}' }), [7]);
});

test('declaration errors', () => {
  assert.throws(() => run('some x, x; x = 1'), (err) => err.code === 'rego_compile_error');
  assert.throws(() => rego({modules:['package test\np := 1 if { some x; true }'],query:'data.test.p = y'}), (err) => err.code === 'rego_compile_error');
  assert.throws(() => run('x = 1; some x'), (err) => err.code === 'rego_compile_error');
  assert.throws(() => run('some 1; true'), (err) => err.code === 'rego_parse_error');
});
