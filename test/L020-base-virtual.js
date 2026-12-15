// L020-base-virtual: base data and rules under one path, merged (DESIGN.md "Rules and
// documents"). A package over a base document answers both sides, a variable ranges
// over the union of their keys once each, and a run-time segment dispatches into the
// merged child. Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (modules, query, extra = {}) => rego({ modules, query, ...extra });
const bindings = (modules, query, extra) => JSON.parse(run(modules, query, extra))
  .map((row) => row.bindings ?? {});

test('a package and the root merge base entries with rule documents, at depth', () => {
  const modules = ['package a.b\np := 1\nq contains 2', 'package a.c'];
  const data = '{"a":{"x":1,"b":{"y":2},"c":{"z":3}},"top":9}';
  assert.deepEqual(bindings(modules, 'data.a = x', { data }), [{
    x: { b: { p: 1, q: [2], y: 2 }, c: { z: 3 }, x: 1 },
  }]);
  assert.deepEqual(bindings(modules, 'data = x', { data }), [{
    x: { a: { b: { p: 1, q: [2], y: 2 }, c: { z: 3 }, x: 1 }, top: 9 },
  }]);
  assert.deepEqual(bindings(modules, 'data.a.b = x', { data }), [{ x: { p: 1, q: [2], y: 2 } }]);
});

test('a variable ranges over the union of base and virtual keys, each once', () => {
  const modules = ['package a.b\nq := 1', 'package a.d\nmetadata := "virtual"'];
  const data = '{"a":{"b":{"metadata":"base-b"},"c":{"metadata":"base-c"}}}';
  assert.deepEqual(bindings(modules, 'data.a[k] = v', { data }), [
    { k: 'b', v: { metadata: 'base-b', q: 1 } },
    { k: 'c', v: { metadata: 'base-c' } },
    { k: 'd', v: { metadata: 'virtual' } },
  ]);
  assert.deepEqual(bindings(modules, 'data.a[k].metadata = v', { data }), [
    { k: 'b', v: 'base-b' },
    { k: 'c', v: 'base-c' },
    { k: 'd', v: 'virtual' },
  ]);
  assert.deepEqual(bindings(modules, 'data[k] = v', { data }), [
    { k: 'a', v: { b: { metadata: 'base-b', q: 1 }, c: { metadata: 'base-c' }, d: { metadata: 'virtual' } } },
  ]);
  // Rows come back sorted by their canonical text, not in ranging order.
  assert.deepEqual(bindings(modules, 'data.a[k][j] = v', { data }), [
    { j: 'metadata', k: 'b', v: 'base-b' },
    { j: 'metadata', k: 'c', v: 'base-c' },
    { j: 'metadata', k: 'd', v: 'virtual' },
    { j: 'q', k: 'b', v: 1 },
  ]);
});

test('ground and run-time segments dispatch into the merged document', () => {
  const modules = ['package bar\np := 7'];
  const data = '{"bar":{"q":"8"}}';
  assert.deepEqual(bindings(modules, 'data.bar.p = x', { data }), [{ x: 7 }]);
  assert.deepEqual(bindings(modules, 'data.bar.q = x', { data }), [{ x: '8' }]);
  assert.deepEqual(bindings(modules, 'k := "p"; data.bar[k] = x', { data }), [{ k: 'p', x: 7 }]);
  assert.deepEqual(bindings(modules, 'k := "q"; data.bar[k] = x', { data }), [{ k: 'q', x: '8' }]);
  assert.deepEqual(bindings(modules, 'data.bar[input.k] = x', { data, input: '{"k":"q"}' }), [{ x: '8' }]);
  assert.deepEqual(bindings(modules, 'data.bar[input.k] = x', { data, input: '{"k":"zz"}' }), []);
});

test('empty packages and undefined rules leave the base document standing', () => {
  const modules = [
    'package topdown.a.b.c.undefined1\np if false\nq if false',
    'package topdown.a.b.c.empty',
    'package topdown.g.h\np if false',
  ];
  const data = '{"topdown":{"g":{"h":{"k":[1,2,3]}}}}';
  assert.deepEqual(bindings(modules, 'data.topdown.g = x', { data }), [{ x: { h: { k: [1, 2, 3] } } }]);
  assert.deepEqual(bindings(modules, 'data.topdown.a.b.c = x', { data }), [{
    x: { empty: {}, undefined1: {} },
  }]);
  assert.deepEqual(bindings(modules, 'data.topdown[k] = v', { data }), [
    { k: 'a', v: { b: { c: { empty: {}, undefined1: {} } } } },
    { k: 'g', v: { h: { k: [1, 2, 3] } } },
  ]);
});

test('a function contributes no entry; a base value under its name stands', () => {
  const modules = ['package test\nf(x) := x\nq := 2'];
  const data = '{"test":{"f":99,"r":3}}';
  assert.deepEqual(bindings(modules, 'data.test = x', { data }), [{ x: { f: 99, q: 2, r: 3 } }]);
  assert.deepEqual(bindings(modules, 'data.test[k] = v', { data }), [
    { k: 'f', v: 99 },
    { k: 'q', v: 2 },
    { k: 'r', v: 3 },
  ]);
  assert.deepEqual(bindings(modules, 'k := "f"; data.test[k] = x', { data }), [{ k: 'f', x: 99 }]);
});

test('a partial object rule merges with the base object under it', () => {
  const modules = ['package test\np["a"] := 1\np.q.r := 2'];
  const data = '{"test":{"p":{"b":3,"q":{"s":4}},"t":5}}';
  assert.deepEqual(bindings(modules, 'data.test = x', { data }), [{
    x: { p: { a: 1, b: 3, q: { r: 2, s: 4 } }, t: 5 },
  }]);
  assert.deepEqual(bindings(modules, 'data.test.p[k] = v', { data }), [
    { k: 'a', v: 1 },
    { k: 'b', v: 3 },
    { k: 'q', v: { r: 2, s: 4 } },
  ]);
  assert.deepEqual(bindings(modules, 'data.test.p.q.s = x', { data }), [{ x: 4 }]);
  assert.deepEqual(bindings(modules, 'data.test.p.b = x', { data }), [{ x: 3 }]);
});

test('an array base ranges by index beside the virtual keys', () => {
  const modules = ['package test\np := 1'];
  const data = '{"test":[10,20]}';
  assert.deepEqual(bindings(modules, 'data.test[k] = v', { data }), [
    { k: 'p', v: 1 },
    { k: 0, v: 10 },
    { k: 1, v: 20 },
  ]);
  assert.deepEqual(bindings(modules, 'data.test = x', { data }), [{ x: { p: 1 } }]);
  const undef = ['package test\np := 1 if false'];
  assert.deepEqual(bindings(undef, 'data.test = x', { data }), [{ x: [10, 20] }]);
  assert.deepEqual(bindings(undef, 'data.test[k] = v', { data }), [
    { k: 0, v: 10 },
    { k: 1, v: 20 },
  ]);
});

test('ground dispatch is lazy; enumerating a merged package reads its document', () => {
  const conflict = ['package test\nx.q := 1\nx.q := 2\nx.b.c := 3\ny.b.c := 4'];
  const data = '{"test":{"r":{"b":{"c":9}}}}';
  assert.deepEqual(bindings(conflict, 'data.test.y.b.c = v', { data }), [{ v: 4 }]);
  assert.deepEqual(bindings(conflict, 'k := "y"; data.test[k].b.c = v', { data }), [
    { k: 'y', v: 4 },
  ]);
  for (const query of ['data.test = x', 'data.test[k].b.c = v']) {
    assert.throws(
      () => run(conflict, query, { data }),
      (err) => err.code === 'eval_conflict_error'
        && err.message.startsWith('rule data.test.x.q produced conflicting values'),
    );
  }
  const failing = ['package test\nx.q := div(1, 0)\nx.b := 3\nz := 4'];
  assert.deepEqual(bindings(failing, 'data.test[k] = v', { data: '{"test":{"r":9}}' }), [
    { k: 'r', v: 9 },
    { k: 'x', v: { b: 3 } },
    { k: 'z', v: 4 },
  ]);
  for (const query of ['data.test = x', 'data.test[k].b = v']) {
    assert.throws(
      () => run(failing, query, { data: '{"test":{"r":9}}', strict: true }),
      (err) => err.code === 'eval_builtin_error' && err.message === 'div: divide by zero',
    );
  }
  // An array base still enumerates by index, but its virtual children are read first.
  assert.throws(
    () => run(conflict, 'data.test[k].b.c = v', { data: '{"test":[9]}' }),
    (err) => err.code === 'eval_conflict_error',
  );
  // Equal spellings are both read; a later undefined rule leaves the earlier standing.
  const spelled = ['package test\np[1] := 10\np[1.0] := 11 if false'];
  assert.deepEqual(bindings(spelled, 'data.test = x', { data: '{"test":{"z":9}}' }), [
    { x: { p: { 1: 10 }, z: 9 } },
  ]);
  assert.deepEqual(bindings(spelled, 'data.test[k] = v', { data: '{"test":{"z":9}}' }), [
    { k: 'p', v: { 1: 10 } },
    { k: 'z', v: 9 },
  ]);
});

test('non-string virtual keys merge over the base value their path names', () => {
  const modules = ['package test\np[1].a := 10'];
  const data = '{"test":{"p":{"1":{"b":2},"c":3}}}';
  assert.deepEqual(bindings(modules, 'data.test.p[1] = x', { data }), [{ x: { a: 10, b: 2 } }]);
  assert.deepEqual(bindings(modules, 'data.test.p["1"] = x', { data }), [{ x: { b: 2 } }]);
  assert.deepEqual(bindings(modules, 'data.test.p[k] = v', { data }), [
    { k: '1', v: { b: 2 } },
    { k: 'c', v: 3 },
    { k: 1, v: { a: 10, b: 2 } },
  ]);
});

test('rules read merged documents by ranging and by dispatch', () => {
  const modules = [
    'package a.b\nq := 1',
    'package use\nr contains k if data.a[k].metadata\ns := data.a[input.k]',
  ];
  const data = '{"a":{"b":{"metadata":"base-b"},"c":{"metadata":"base-c"}}}';
  assert.deepEqual(bindings(modules, 'data.use.r = x', { data }), [{ x: ['b', 'c'] }]);
  assert.deepEqual(bindings(modules, 'data.use.s = x', { data, input: '{"k":"b"}' }), [
    { x: { metadata: 'base-b', q: 1 } },
  ]);
});

test('base data elsewhere, and an empty base object, leave the virtual document whole', () => {
  const modules = ['package test\np := 2'];
  assert.deepEqual(bindings(modules, 'data.test[k] = v', { data: '{"other":{"x":1}}' }), [
    { k: 'p', v: 2 },
  ]);
  assert.deepEqual(bindings(modules, 'data.test[k] = v', { data: '{"test":{}}' }), [
    { k: 'p', v: 2 },
  ]);
  assert.deepEqual(bindings(modules, 'data.other[k] = v', { data: '{"other":{"x":1}}' }), [
    { k: 'x', v: 1 },
  ]);
});

test('a with replacement shadows the virtual document at its path, unmerged', () => {
  const modules = [
    'package generated\nq["a"] := 1\nq["b"] := 2\n'
      + 'p[x] := y if { data.generated.q[x] = y with data.generated.q as {"a": 3, "c": 4} }',
    'package test.a\nd := 3',
    'package test\ne := 4', 'package use\nr := x if { x = data.test with data.test.a.b as 1 }',
  ];
  assert.deepEqual(bindings(modules, 'data.generated.p = x', { data: '{}' }), [{ x: { a: 3, c: 4 } }]);
  assert.deepEqual(bindings(modules, 'data.use.r = x', { data: '{}' }), [{
    x: { a: { b: 1, d: 3 }, e: 4 },
  }]);
});

test('a ref-head child merges over the base value under its key', () => {
  const modules = ['package test\np.q.r := 2'];
  const data = '{"test":{"p":{"q":{"s":1},"t":2}}}';
  assert.deepEqual(bindings(modules, 'data.test = x', { data }), [{
    x: { p: { q: { r: 2, s: 1 }, t: 2 } },
  }]);
  assert.deepEqual(bindings(modules, 'data.test.p[k] = v', { data }), [
    { k: 'q', v: { r: 2, s: 1 } },
    { k: 't', v: 2 },
  ]);
});

test('enumeration over a merged node yields a shared key once', () => {
  const modules = ['package a.b\nq := 1', 'package a.d\nmetadata := "virtual"'];
  const data = '{"a":{"b":{"metadata":"base-b"},"c":{"metadata":"base-c"}}}';
  assert.deepEqual(bindings(modules, 'x := [k | data.a[k].metadata]', { data }), [
    { x: ['b', 'c', 'd'] },
  ]);
  assert.deepEqual(bindings(modules, 'x := {k: v | v := data.a[k].metadata}', { data }), [
    { x: { b: 'base-b', c: 'base-c', d: 'virtual' } },
  ]);
});

test('several with replacements leave the merged document beside them standing', () => {
  const modules = ['package a.b\nq := 1', 'package a.d\nmetadata := "virtual"'];
  const data = '{"a":{"b":{"metadata":"base-b"},"c":{"metadata":"base-c"}}}';
  assert.deepEqual(
    bindings(modules, 'data.a[k].metadata = v with data.a.b as {"metadata": "mock"}', { data }),
    [
      { k: 'b', v: 'mock' },
      { k: 'c', v: 'base-c' },
      { k: 'd', v: 'virtual' },
    ],
  );
  assert.deepEqual(
    bindings(modules, 'data.a.d = x with data.a.b as {"metadata": "mock"} with data.a.c as {"m": 2}', { data }),
    [{ x: { metadata: 'virtual' } }],
  );
});
