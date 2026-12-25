// L019-virtual-docs: virtual documents. Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const rows = (modules, query, extra = {}) => JSON.parse(rego({ modules, query, ...extra }))
  .map((row) => [row.bindings ?? null, row.expressions.at(-1).value]);

test('a ref that stops above rules reads the package as an object', () => {
  assert.deepEqual(rows(['package a.b.c\np := 1\n'], 'data.a'), [[null, { b: { c: { p: 1 } } }]]);
  assert.deepEqual(rows(['package a.b\np := 1 if { false }\n'], 'data.a'), [[null, { b: {} }]]);
  const mixed = 'package test\np contains 1\nq := 2\nf(x) := x\nr := 3 if { false }\n';
  assert.deepEqual(rows([mixed], 'data.test'), [[null, { p: [1], q: 2 }]]);
});

test('a variable over nested packages binds each key', () => {
  assert.deepEqual(rows(['package a.b.c\np := 1\n'], 'data.a[x]'), [[{ x: 'b' }, { c: { p: 1 } }]]);
  assert.deepEqual(rows(['package test\np := 1\n'], 'data[x]'), [[{ x: 'test' }, { p: 1 }]]);
  assert.deepEqual(
    rows(['package a.b\np := 1\nq := 2\n'], 'data.a[x][y]'),
    [[{ x: 'b', y: 'p' }, 1], [{ x: 'b', y: 'q' }, 2]],
  );
});

test('a variable over intermediate rule heads binds each key', () => {
  const mod = 'package test\np.q.r := 1\np.q.s := 2\n';
  assert.deepEqual(rows([mod], 'data.test.p[x]'), [[{ x: 'q' }, { r: 1, s: 2 }]]);
  assert.deepEqual(
    rows(['package test\np.q := 1\nr.q := 2\n'], 'data.test[x].q'),
    [[{ x: 'p' }, 1], [{ x: 'r' }, 2]],
  );
});

test('only the branch the ref reads is evaluated', () => {
  const mod = 'package a.b\np := 1\nq := data.a[x].p\n';
  assert.deepEqual(rows([mod], 'data.a.b.q'), [[null, 1]]);
});

test('a computed prefix segment dispatches dynamically', () => {
  assert.deepEqual(
    rows(['package a.b\np := 1\n'], 'data[input.k][x]', { input: '{"k":"a"}' }),
    [[{ x: 'b' }, { p: 1 }]],
  );
});

test('an extent reads its children in key order, so the first error is OPA\'s', () => {
  const mod = 'package test\nz := 1\nz := 2\na := 3\na := 4\n';
  assert.throws(() => rows([mod], 'data.test = x'), /rule data\.test\.a produced conflicting values/);
  assert.throws(() => rows([mod], 'data.test[x] = v'), /rule data\.test\.a produced conflicting values/);
});

test('a local named data shadows the document root', () => {
  assert.deepEqual(
    rows(['package test\np := 1\n'], 'data := {"a": 10}; data[x] = v'),
    [[{ data: { a: 10 }, v: 10, x: 'a' }, true]],
  );
});

test('a variable binds base keys and virtual keys alike', () => {
  const mod = 'package a.b\np := 1\n';
  assert.deepEqual(
    rows([mod], 'data.a[x] = v', { data: '{"a":{"c":{"q":2}}}' }),
    [[{ v: { p: 1 }, x: 'b' }, true], [{ v: { q: 2 }, x: 'c' }, true]],
  );
  assert.deepEqual(
    rows([mod], 'data = v', { data: '{"a":{"c":{"q":2}}}' }),
    [[{ v: { a: { b: { p: 1 }, c: { q: 2 } } } }, true]],
  );
});

test('only the read key of a partial object is evaluated, through a variable too', () => {
  const mod = 'package test\np["a"] := 1\np["a"] := 2\np["b"] := 3\nq := 9\n';
  assert.deepEqual(rows([mod], 'data.test[x].b = v'), [[{ v: 3, x: 'p' }, true]]);
});
