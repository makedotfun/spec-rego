// L019-virtual-docs: virtual documents (DESIGN.md "Rules and documents"). A ref that stops
// above rules answers the package as an object, a variable in a ref over the rule tree ranges
// over the documents under it, and a segment known only at run time dispatches to the document
// it names. Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (modules, query, extra = {}) => rego({ modules, query, ...extra });
const bindings = (modules, query, extra) => JSON.parse(run(modules, query, extra))
  .map((row) => row.bindings ?? {});

test('a package, and the root, answer as objects of their documents', () => {
  const modules = [
    'package test\np := 1\nq := 2 if false\nf(x) := x\ns contains 3\ndefault d := 4',
    'package test.a.b\nr := 5',
    'package empty.pkg',
    'package other\ndefault g(x) := 6',
  ];
  assert.deepEqual(bindings(modules, 'data.test = x'), [{
    x: { a: { b: { r: 5 } }, d: 4, p: 1, s: [3] },
  }]);
  assert.deepEqual(bindings(modules, 'data = x'), [{
    x: {
      empty: { pkg: {} },
      other: {},
      test: { a: { b: { r: 5 } }, d: 4, p: 1, s: [3] },
    },
  }]);
  assert.deepEqual(bindings(modules, 'data.empty = x'), [{ x: { pkg: {} } }]);
  assert.deepEqual(bindings(modules, 'data.nope = x'), []);
});

test('empty partial rules are documents; an undefined complete rule is none', () => {
  const modules = ['package test\np contains 1 if false\nq[k] := 1 if { k := "a"; false }\nr := 3 if false'];
  assert.deepEqual(bindings(modules, 'data.test = x'), [{ x: { p: [], q: {} } }]);
  assert.deepEqual(bindings(modules, 'data.test[k] = v'), [
    { k: 'p', v: [] },
    { k: 'q', v: {} },
  ]);
});

test('a variable ranges over nested documents, at any depth', () => {
  const modules = ['package test\na.b := 2\na.c := 3\nd := 4', 'package other\nq := 5'];
  assert.deepEqual(bindings(modules, 'data.test[k] = v'), [
    { k: 'a', v: { b: 2, c: 3 } },
    { k: 'd', v: 4 },
  ]);
  assert.deepEqual(bindings(modules, 'data[k] = v'), [
    { k: 'other', v: { q: 5 } },
    { k: 'test', v: { a: { b: 2, c: 3 }, d: 4 } },
  ]);
  assert.deepEqual(bindings(modules, 'data.test[k][j] = v'), [
    { j: 'b', k: 'a', v: 2 },
    { j: 'c', k: 'a', v: 3 },
  ]);
  const deep = ['package a.b.c.d\np := 1'];
  assert.deepEqual(bindings(deep, 'data[k1][k2][k3][k4][k5] = v'), [
    { k1: 'a', k2: 'b', k3: 'c', k4: 'd', k5: 'p', v: 1 },
  ]);
  assert.deepEqual(bindings(modules, 'data.test[k].b = v'), [{ k: 'a', v: 2 }]);
  assert.deepEqual(bindings(modules, 'data[k].q = v'), [{ k: 'other', v: 5 }]);
});

test('ranging skips functions and undefined rules, and keeps empty packages', () => {
  const modules = ['package test\np.q.f(x) := x\nr := 1 if false\ns := 2', 'package test.empty'];
  assert.deepEqual(bindings(modules, 'data.test[k] = v'), [
    { k: 'empty', v: {} },
    { k: 'p', v: { q: {} } },
    { k: 's', v: 2 },
  ]);
});

test('a segment known at run time dispatches to the document it names', () => {
  const modules = ['package test\na.b := 2\na.c := 3\nf(x) := x\np := 1 if false'];
  assert.deepEqual(bindings(modules, 'k := "a"; data.test[k][j] = v'), [
    { j: 'b', k: 'a', v: 2 },
    { j: 'c', k: 'a', v: 3 },
  ]);
  assert.deepEqual(bindings(modules, 'data.test[input.k] = v', { input: '{"k":"a"}' }), [
    { v: { b: 2, c: 3 } },
  ]);
  assert.deepEqual(bindings(modules, 'data.test[input.k] = v', { input: '{"k":"zz"}' }), []);
  assert.deepEqual(bindings(modules, 'data.test[input.k] = v', { input: '{"k":"f"}' }), []);
  assert.deepEqual(bindings(modules, 'data.test[input.k] = v', { input: '{"k":"p"}' }), []);
  assert.deepEqual(
    bindings(modules, 'data.test[input.ks[_]].b = v', { input: '{"ks":["a","zz"]}' }),
    [{ v: 2 }],
  );
});

test('ground dispatch is lazy; enumerating a package reads its extent', () => {
  const conflict = ['package test\nx.q := 1\nx.q := 2\nx.b.c := 3\ny.b.c := 4'];
  assert.deepEqual(bindings(conflict, 'data.test.y.b.c = v'), [{ v: 4 }]);
  assert.deepEqual(bindings(conflict, 'k := "y"; data.test[k].b.c = v'), [{ k: 'y', v: 4 }]);
  for (const query of ['data.test = x', 'data.test[k].b.c = v']) {
    assert.throws(
      () => run(conflict, query),
      (err) => err.code === 'eval_conflict_error'
        && err.message.startsWith('rule data.test.x.q produced conflicting values'),
    );
  }
  const failing = ['package test\nx.q := div(1, 0)\nx.b.c := 3\ny.b.c := 4'];
  assert.deepEqual(bindings(failing, 'data.test.y.b.c = v', { strict: true }), [{ v: 4 }]);
  assert.throws(
    () => run(failing, 'data.test[k].b.c = v', { strict: true }),
    (err) => err.code === 'eval_builtin_error' && err.message === 'div: divide by zero',
  );
  const objectConflict = ['package test\nx.p[k] := 1 if k := "a"\nx.p[k] := 2 if k := "a"\nx.p[k] := 3 if k := "b"\ny.p[k] := 4 if k := "b"'];
  assert.deepEqual(bindings(objectConflict, 'data.test.y.p.b = v'), [{ v: 4 }]);
  assert.throws(
    () => run(objectConflict, 'data.test[k].p.b = v'),
    (err) => err.code === 'eval_conflict_error' && err.message === 'object keys must be unique',
  );
});

test('a builtin error in a child leaves it out, unless strict', () => {
  const modules = ['package test\nx.q := div(1, 0)\nx.b := 3\nz := 4'];
  assert.deepEqual(bindings(modules, 'data.test = x'), [{ x: { x: { b: 3 }, z: 4 } }]);
  assert.deepEqual(bindings(modules, 'data.test[k] = v'), [
    { k: 'x', v: { b: 3 } },
    { k: 'z', v: 4 },
  ]);
  assert.throws(
    () => run(modules, 'data.test = x', { strict: true }),
    (err) => err.code === 'eval_builtin_error' && err.message === 'div: divide by zero',
  );
});

test('non-string keys range in compare order, equal spellings as one', () => {
  const modules = ['package test\np[true].a := 1\np[null].a := 2\np[1].a := 3\np["a"].a := 4'];
  // Rows come back sorted by their canonical text, not in ranging order.
  assert.deepEqual(bindings(modules, 'data.test.p[k] = v'), [
    { k: 'a', v: { a: 4 } },
    { k: 1, v: { a: 3 } },
    { k: null, v: { a: 2 } },
    { k: true, v: { a: 1 } },
  ]);
  const spelled = ['package test\np[1].a := 10\np[1.0].a := 11'];
  assert.deepEqual(bindings(spelled, 'data.test.p[k] = v'), [{ k: 1, v: { a: 11 } }]);
  assert.deepEqual(bindings(spelled, 'data.test.p[1].a = x'), [{ x: 10 }]);
  assert.deepEqual(bindings(spelled, 'data.test.p[1.0].a = x'), [{ x: 11 }]);
  const laterUndefined = ['package test\np[1] := 10\np[1.0] := 11 if false'];
  assert.deepEqual(bindings(laterUndefined, 'data.test.p = x'), [{ x: { 1: 10 } }]);
  assert.deepEqual(bindings(laterUndefined, 'data.test.p[k] = v'), [{ k: 1, v: 10 }]);
});

test('rules read nested documents by ranging and by dispatch', () => {
  const modules = [
    'package test\na.b := 2\na.c := 3',
    'package use\nimport data.test\nr contains k if test.a[k] = _\ns := test[input.k]',
  ];
  assert.deepEqual(bindings(modules, 'data.use.r = x'), [{ x: ['b', 'c'] }]);
  assert.deepEqual(bindings(modules, 'data.use.s = x', { input: '{"k":"a"}' }), [
    { x: { b: 2, c: 3 } },
  ]);
  const relative = ['package test\na.b.c := 2\na.d := 3\nr contains k if a[k] = _'];
  assert.deepEqual(bindings(relative, 'data.test.r = x'), [{ x: ['b', 'd'] }]);
});

test('base data elsewhere, and an empty base object, leave the virtual document whole', () => {
  const modules = ['package test\na.b := 2'];
  assert.deepEqual(bindings(modules, 'data.test[k] = v', { data: '{"other":{"x":1}}' }), [
    { k: 'a', v: { b: 2 } },
  ]);
  assert.deepEqual(bindings(modules, 'data[k] = v', { data: '{}' }), [
    { k: 'test', v: { a: { b: 2 } } },
  ]);
  assert.deepEqual(bindings(modules, 'data.test[k] = v', { data: '{"test":{}}' }), [
    { k: 'a', v: { b: 2 } },
  ]);
});
