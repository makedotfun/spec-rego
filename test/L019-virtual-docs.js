// L019-virtual-docs: virtual documents and dynamic dispatch (DESIGN.md "Rules and documents").
// Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const rows = (modules, query, extra = {}) => JSON.parse(rego({ modules, query, ...extra }))
  .map((row) => row.bindings ?? {})
  .sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1));

const NESTED = ['package a.b\np := 1\n', 'package a.c\nq := 2\n'];

test('a package as an object, nested packages included', () => {
  assert.deepEqual(rows(NESTED, 'data.a = x'), [{ x: { b: { p: 1 }, c: { q: 2 } } }]);
  assert.deepEqual(rows(['package test\np := 1\n'], 'data = x'), [{ x: { test: { p: 1 } } }]);
  assert.deepEqual(rows(['package test\n'], 'data.test = x'), [{ x: {} }]);
});

test('undefined rules and functions contribute nothing to an extent', () => {
  const modules = ['package test\np := 1 if { false }\nq := 2\nf(x) := x + 1\n'];
  assert.deepEqual(rows(modules, 'data.test = x'), [{ x: { q: 2 } }]);
  assert.deepEqual(rows(['package test\nf(x) := x + 1\n'], 'data.test = x'), [{ x: {} }]);
});

test('a variable over a flat package binds each rule name', () => {
  const modules = ['package test\np := 1\nq := 2\n'];
  assert.deepEqual(rows(modules, 'data.test[k] = x'), [{ k: 'p', x: 1 }, { k: 'q', x: 2 }]);
});

test('dynamic dispatch over nested packages', () => {
  assert.deepEqual(rows(NESTED, 'data.a[k] = x'),
    [{ k: 'b', x: { p: 1 } }, { k: 'c', x: { q: 2 } }]);
  assert.deepEqual(rows(['package a.b\np := 1\n', 'package a.c\np := 2\n'], 'data.a[k].p = x'),
    [{ k: 'b', x: 1 }, { k: 'c', x: 2 }]);
  assert.deepEqual(rows(NESTED, 'data.a[k][j] = x'),
    [{ j: 'p', k: 'b', x: 1 }, { j: 'q', k: 'c', x: 2 }]);
  assert.deepEqual(rows(['package test\np := 1\n'], 'data[k] = x'), [{ k: 'test', x: { p: 1 } }]);
  assert.deepEqual(rows(['package test\np := 1\n'], 'data[k].p = x'), [{ k: 'test', x: 1 }]);
});

test('dispatch in a rule body and a comprehension', () => {
  const modules = [...NESTED, 'package use\nr := [v | v := data.a[k][j]]\n'];
  assert.deepEqual(rows(modules, 'data.use.r = x'), [{ x: [1, 2] }]);
  assert.deepEqual(rows(NESTED, 'x := [k | data.a[k]]'), [{ x: ['b', 'c'] }]);
});

test('a computed prefix segment still dispatches', () => {
  const modules = ['package a.b\np := 1\n', 'package a.c\np := 2\n'];
  assert.deepEqual(rows(modules, 'data[input.pkg][k] = x', { input: '{"pkg":"a"}' }),
    [{ k: 'b', x: { p: 1 } }, { k: 'c', x: { p: 2 } }]);
  assert.deepEqual(rows(modules, 'k := "a"; data[k][j].p = x'),
    [{ j: 'b', k: 'a', x: 1 }, { j: 'c', k: 'a', x: 2 }]);
});

test('empty and function-only packages are {} in a dispatch', () => {
  const modules = ['package a.b\nf(x) := x\n', 'package a.c\nq := 2\n', 'package a.d\n'];
  assert.deepEqual(rows(modules, 'data.a[k] = x'),
    [{ k: 'b', x: {} }, { k: 'c', x: { q: 2 } }, { k: 'd', x: {} }]);
});

test('partial rules under a dispatch keep their whole value', () => {
  const modules = ['package a.b\np["x"] := 1\np.q := 2\n', 'package a.c\ns contains 3\n'];
  assert.deepEqual(rows(modules, 'data.a[k] = x'),
    [{ k: 'b', x: { p: { q: 2, x: 1 } } }, { k: 'c', x: { s: [3] } }]);
});

test('a conflict under a dispatched extent is the conflict error', () => {
  const modules = ['package a.b\np := 1\np := 2\n', 'package a.c\nq := 3\n'];
  assert.throws(() => rego({ modules, query: 'data.a[k] = x' }),
    (err) => err.code === 'eval_conflict_error'
      && err.message.startsWith('rule data.a.b.p produced conflicting values'));
  // A ground ref into the sibling package raises nothing.
  assert.deepEqual(rows(modules, 'data.a.c.q = x'), [{ x: 3 }]);
});

test('an object key conflict under a dispatch is the conflict error', () => {
  const modules = ['package a.b\np["x"] := 1\np["x"] := 2\n', 'package a.c\nq := 3\n'];
  assert.throws(() => rego({ modules, query: 'data.a[k] = x' }),
    (err) => err.code === 'eval_conflict_error');
  // A ground key of the same object rule set is read alone.
  const one = ['package test\np["a"] := 1\np["a"] := 2\np["b"] := 3\n'];
  assert.deepEqual(rows(one, 'data.test.p.b = x'), [{ x: 3 }]);
});
