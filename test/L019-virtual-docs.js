// L019-virtual-docs: virtual documents and variables in refs over the rule tree (DESIGN.md "Rules and
// documents"). Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const rows = (modules, query, extra = {}) => JSON.parse(rego({
  modules: Array.isArray(modules) ? modules : [modules], query, ...extra,
})).map((row) => row.bindings);

test('a variable segment ranges over a nested package', () => {
  assert.deepEqual(rows('package a.b\np := 1', 'data.a[x] = v'), [{ v: { p: 1 }, x: 'b' }]);
  assert.deepEqual(rows('package a.b\np := 1', 'data[x][y] = v'), [{ v: { p: 1 }, x: 'a', y: 'b' }]);
  assert.deepEqual(rows('package a.b\np := 1', 'data.a[x].p = v'), [{ v: 1, x: 'b' }]);
});

test('a variable segment ranges over rules and a sub-package together', () => {
  assert.deepEqual(
    rows(['package test\np := 1', 'package test.sub\nq := 2'], 'data.test[x] = v'),
    [{ v: 1, x: 'p' }, { v: { q: 2 }, x: 'sub' }],
  );
  assert.deepEqual(
    rows('package test\nr.s := 3\np := 1', 'data.test[x] = v'),
    [{ v: 1, x: 'p' }, { v: { s: 3 }, x: 'r' }],
  );
});

test('an undefined rule and a function are left out of the extent', () => {
  assert.deepEqual(rows('package test\np := 1 if { false }\nq := 2', 'data.test[x] = v'), [{ v: 2, x: 'q' }]);
  assert.deepEqual(rows('package test\nf(x) := x\np := 1', 'data.test[x] = v'), [{ v: 1, x: 'p' }]);
});

test('a variable segment ranges over base and virtual keys together', () => {
  assert.deepEqual(
    rows('package test\np := 1', 'data.test[x] = v', { data: '{"test":{"z":9}}' }),
    [{ v: 1, x: 'p' }, { v: 9, x: 'z' }],
  );
});
