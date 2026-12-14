// L019-virtual-docs: observable document and binding behavior, checked against OPA v1.23.0.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const read = (modules, query, extra = {}) =>
  JSON.parse(rego({ modules, query, ...extra })).map((row) => row.bindings);

const regions = [
  'package world.lake\nopen := false\nlake := 4\n',
  'package world.river\nopen := true\n',
  'package world.ocean.deep\n',
  'package world\nf(x) := x\nmissing := 1 if false\nempty contains 2 if false\nnone := null\ndefault alt := 0',
];

test('only documents appear in a package; empty packages and defined falsey values remain', () => {
  assert.deepEqual(read(regions, 'x = data.world'), [{
    x: { lake: { open: false, lake: 4 }, river: { open: true }, ocean: { deep: {} }, empty: [], none: null, alt: 0 },
  }]);
  assert.deepEqual(read(regions, 'x = data.world.ocean.deep'), [{ x: {} }]);
  assert.deepEqual(read(regions, 'x = data.world.missing'), []);
});

test('nested package enumeration binds each variable in its own branch', () => {
  assert.deepEqual(read(regions, 'v = data[p][k].open'), [
    { k: 'lake', p: 'world', v: false }, { k: 'river', p: 'world', v: true },
  ]);
  assert.deepEqual(read(regions, 'v = data.world[k][k]'), [{ k: 'lake', v: 4 }]);
  assert.deepEqual(read(regions, 'v = data.world[input.names[i]].open', { input: '{"names":["river","lake"]}' }),
    [{ i: 0, v: true }, { i: 1, v: false }]);
});

test('rules consuming a dynamic package ref see all matching bindings', () => {
  const caller = 'package overview\nflags[k] := v if v := data.world[k].open\nfree contains k if data.world[k].open';
  assert.deepEqual(read([...regions, caller], 'x = data.overview'),
    [{ x: { flags: { lake: false, river: true }, free: ['river'] } }]);
});

test('a ground suffix under a dynamic ref does not demand unrelated conflicting rules', () => {
  const modules = [
    'package a\nb.ok := 1\nb.bad := 2\nb.bad := 3',
    'package a.c\nitems[k] := 4 if k := "ok"\nitems[k] := 1 if k := "bad"\nitems[k] := 2 if k := "bad"',
  ];
  assert.deepEqual(read(modules, 'v = data.a[k].ok'), [{ k: 'b', v: 1 }]);
  assert.deepEqual(read(modules, 'v = data.a[k].items.ok'), [{ k: 'c', v: 4 }]);
  assert.throws(() => read(modules, 'v = data.a[k].items'), { code: 'eval_conflict_error' });
  assert.throws(() => read(modules, 'v = data.a[k].bad'), { code: 'eval_conflict_error' });
});

test('the root document omits system but explicit and bound refs can read it', () => {
  const modules = ['package system\nversion := 2', 'package app.system\nversion := 1'];
  assert.deepEqual(read(modules, 'x = data'), [{ x: { app: { system: { version: 1 } } } }]);
  assert.deepEqual(read(modules, 'v = data[k].version'), [{ k: 'system', v: 2 }]);
  assert.deepEqual(read(modules, 'v = data.system.version'), [{ v: 2 }]);
});

test('typed segments are not stringified, and ground lookup preserves numeric spelling', () => {
  const modules = ['package a\np[true] := 1\np["true"] := 2\np[3] := 4\np[null] := 5'];
  assert.deepEqual(read(modules, 'v = data.a[k][true]'), [{ k: 'p', v: 1 }]);
  assert.deepEqual(read(modules, 'v = data.a[k]["true"]'), [{ k: 'p', v: 2 }]);
  assert.deepEqual(read(modules, 'v = data.a[k][3.0]'), []);
  assert.deepEqual(read(modules, 'v = data.a[k][null]'), [{ k: 'p', v: 5 }]);
});

test('equal numeric keys combine disjoint branches only when making an extent', () => {
  const modules = ['package a\np[1].b := 1\np[1.0].c := 2'];
  assert.deepEqual(read(modules, 'x = data.a.p'), [{ x: { 1: { b: 1, c: 2 } } }]);
  assert.deepEqual(read(modules, 'x = data.a.p[1.0]'), [{ x: { c: 2 } }]);
  const collide = ['package a\np[1] := 1\np[1.0] := 2'];
  assert.deepEqual(read(collide, 'x = data.a.p'), []);
  assert.deepEqual(read(collide, 'x = data.a'), [{ x: {} }]);
});
