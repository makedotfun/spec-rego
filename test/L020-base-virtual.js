// L020-base-virtual: virtual over base documents (DESIGN.md "Rules and documents").
// Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const rows = (modules, query, extra = {}) => JSON.parse(rego({ modules, query, ...extra }))
  .map((row) => row.bindings ?? {})
  .sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1));

const PKG = ['package a.b\np := 1\n', 'package a.c\nq := 2\n'];

test('a package document merges base siblings at every depth', () => {
  const data = '{"a":{"b":{"x":10},"c":{"y":20},"d":30}}';
  assert.deepEqual(rows(PKG, 'data.a = x', { data }),
    [{ x: { b: { p: 1, x: 10 }, c: { q: 2, y: 20 }, d: 30 } }]);
  assert.deepEqual(rows(PKG, 'data.a.b = x', { data }), [{ x: { p: 1, x: 10 } }]);
  assert.deepEqual(rows(PKG, 'data = x', { data }),
    [{ x: { a: { b: { p: 1, x: 10 }, c: { q: 2, y: 20 }, d: 30 } } }]);
});

test('enumeration yields base and virtual keys once each, values merged', () => {
  const modules = ['package a.b\nq := 1\n', 'package a.d\nmetadata := "virtual"\n'];
  const data = '{"a":{"b":{"metadata":"interesting"},"c":{"metadata":"other"}}}';
  assert.deepEqual(rows(modules, 'data.a[k].metadata = x', { data }),
    [{ k: 'b', x: 'interesting' }, { k: 'c', x: 'other' }, { k: 'd', x: 'virtual' }]);
  assert.deepEqual(rows(modules, 'data.a[k] = x', { data }), [
    { k: 'b', x: { metadata: 'interesting', q: 1 } },
    { k: 'c', x: { metadata: 'other' } },
    { k: 'd', x: { metadata: 'virtual' } },
  ]);
  assert.deepEqual(rows(modules, 'x := sort([k | data.a[k].metadata])', { data }),
    [{ x: ['b', 'c', 'd'] }]);
});

test('enumeration at the root and under a computed prefix', () => {
  const data = '{"a":{"x":1},"z":2}';
  assert.deepEqual(rows(PKG, 'data[k] = x', { data }), [
    { k: 'a', x: { b: { p: 1 }, c: { q: 2 }, x: 1 } },
    { k: 'z', x: 2 },
  ]);
  assert.deepEqual(rows(PKG, 'data[input.pkg][k] = x',
    { data: '{"a":{"b":{"x":10}}}', input: '{"pkg":"a"}' }),
    [{ k: 'b', x: { p: 1, x: 10 } }, { k: 'c', x: { q: 2 } }]);
});

test('a partial object merges the base keys under its own path', () => {
  const modules = ['package a\np["x"] := 1\np.q := 2\n'];
  assert.deepEqual(rows(modules, 'data.a.p = x', { data: '{"a":{"p":{"y":3}}}' }),
    [{ x: { q: 2, x: 1, y: 3 } }]);
  assert.deepEqual(rows(modules, 'data.a.p[k] = x', { data: '{"a":{"p":{"y":3}}}' }),
    [{ k: 'q', x: 2 }, { k: 'x', x: 1 }, { k: 'y', x: 3 }]);
  assert.deepEqual(rows(modules, 'data.a = x', { data: '{"a":{"p":{"y":3},"s":0}}' }),
    [{ x: { p: { q: 2, x: 1, y: 3 }, s: 0 } }]);
});

test('empty packages and undefined rules leave the base standing', () => {
  assert.deepEqual(rows(['package a.b\n'], 'data.a = x', { data: '{"a":{"b":{"x":1},"c":2}}' }),
    [{ x: { b: { x: 1 }, c: 2 } }]);
  assert.deepEqual(rows(['package a.b\n'], 'data.a.b = x', { data: '{"a":{"b":5}}' }),
    [{ x: 5 }]);
  assert.deepEqual(rows(['package a\np := 1 if { false }\nq := 2\n'], 'data.a = x',
    { data: '{"a":{"s":3}}' }), [{ x: { q: 2, s: 3 } }]);
  assert.deepEqual(rows(['package a\np := 1 if { false }\nq := 2\n'], 'data.a[k] = x',
    { data: '{"a":{"s":3}}' }), [{ k: 'q', x: 2 }, { k: 's', x: 3 }]);
});

test('a function contributes nothing; base data at its path stands', () => {
  const modules = ['package a\nf(x) := x + 1\nq := 2\n'];
  const data = '{"a":{"f":{"x":1},"s":3}}';
  assert.deepEqual(rows(modules, 'data.a = x', { data }),
    [{ x: { f: { x: 1 }, q: 2, s: 3 } }]);
  assert.deepEqual(rows(modules, 'data.a[k] = x', { data }),
    [{ k: 'f', x: { x: 1 } }, { k: 'q', x: 2 }, { k: 's', x: 3 }]);
  assert.deepEqual(rows(modules, 'data.a[input.k] = x', { data, input: '{"k":"f"}' }),
    [{ x: { x: 1 } }]);
  assert.deepEqual(rows(modules, 'data.a[input.k][j] = x', { data, input: '{"k":"f"}' }),
    [{ j: 'x', x: 1 }]);
});

test('base arrays enumerate by index beside virtual keys', () => {
  const modules = ['package a.b\n'];
  const data = '{"a":[10,20]}';
  assert.deepEqual(rows(modules, 'data.a[k] = x', { data }),
    [{ k: 'b', x: {} }, { k: 0, x: 10 }, { k: 1, x: 20 }]);
  assert.deepEqual(rows(['package a\np := 1\n'], 'data.a[k] = x',
    { data: '{"a":{"0":"base"}}' }), [{ k: '0', x: 'base' }, { k: 'p', x: 1 }]);
});

test('a conflict under a merged document is the conflict error', () => {
  const modules = ['package a.b\np := 1\np := 2\n', 'package a.c\nq := 3\n'];
  const data = '{"a":{"s":0}}';
  assert.throws(() => rego({ modules, query: 'data.a = x', data }),
    (err) => err.code === 'eval_conflict_error');
  assert.throws(() => rego({ modules, query: 'data.a[k] = x', data }),
    (err) => err.code === 'eval_conflict_error');
  // A ground ref into the sibling package raises nothing.
  assert.deepEqual(rows(modules, 'data.a.c.q = x', { data }), [{ x: 3 }]);
});

test('merged documents in rule bodies and comprehensions', () => {
  const modules = [...PKG, 'package use\nr := [v | v := data.a[k].p]\ns := data.a\n'];
  const data = '{"a":{"b":{"x":10},"d":{"p":99}}}';
  assert.deepEqual(rows(modules, 'data.use.r = x', { data }), [{ x: [1, 99] }]);
  assert.deepEqual(rows(modules, 'data.use.s = x', { data }),
    [{ x: { b: { p: 1, x: 10 }, c: { q: 2 }, d: { p: 99 } } }]);
});
