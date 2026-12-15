// L019-virtual-docs: packages as objects, variables over the rule tree and dynamic dispatch.
// Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const rows = (modules, query, extra = {}) => JSON.parse(rego({ modules, query, ...extra }))
  .map((row) => row.bindings ?? {});

test('a variable over nested packages binds each child document', () => {
  const modules = ['package a.b\np := 1', 'package a.c\nq := 2'];
  assert.deepEqual(rows(modules, 'data.a[k] = v'), [{ k: 'b', v: { p: 1 } }, { k: 'c', v: { q: 2 } }]);
  assert.deepEqual(rows(modules, 'data.a[k][j] = v'), [{ j: 'p', k: 'b', v: 1 }, { j: 'q', k: 'c', v: 2 }]);
  assert.deepEqual(rows(modules, 'data[k] = v'), [{ k: 'a', v: { b: { p: 1 }, c: { q: 2 } } }]);
});

test('a ref that stops above rules is the whole extent, empty packages included', () => {
  assert.deepEqual(rows(['package a.b'], 'data.a = v'), [{ v: { b: {} } }]);
  assert.deepEqual(rows(['package a.b\np if { false }'], 'data.a[k] = v'), [{ k: 'b', v: {} }]);
  const partial = ['package a.b\ns contains 1\ns contains 2\no[x] := x if { x := "m" }'];
  assert.deepEqual(rows(partial, 'data.a[k] = v'), [{ k: 'b', v: { o: { m: 'm' }, s: [1, 2] } }]);
});

test('functions are no part of a virtual document, however they are named', () => {
  const modules = ['package a\nf(x) := x\nq := 2'];
  assert.deepEqual(rows(modules, 'data.a[k] = v'), [{ k: 'q', v: 2 }]);
  assert.deepEqual(rows(modules, 'data.a[input.k] = v', { input: '{"k":"f"}' }), []);
  assert.deepEqual(rows(modules, 'k := "f"; data.a[k] = v'), []);
});

test('ground multi-key heads stand in the tree like packages', () => {
  const modules = ['package a\np.q.r := 1\np.q.s := 2\np[1].t := 3'];
  assert.deepEqual(rows(modules, 'data.a.p[k] = v'), [{ k: 'q', v: { r: 1, s: 2 } }, { k: 1, v: { t: 3 } }]);
  assert.deepEqual(rows(modules, 'data.a[k] = v'), [{ k: 'p', v: { 1: { t: 3 }, q: { r: 1, s: 2 } } }]);
});

test('dynamic dispatch follows a run-time key through the tree', () => {
  const modules = ['package a.b\np := 1', 'package c.d\np := 2'];
  assert.deepEqual(rows(modules, 'data[input.p][k] = v', { input: '{"p":"c"}' }), [{ k: 'd', v: { p: 2 } }]);
  assert.deepEqual(rows(modules, 'data.a[input.k].p = v', { input: '{"k":"b"}' }), [{ v: 1 }]);
  assert.deepEqual(rows(modules, 'data.a[input.k] = v', { input: '{"k":"z"}' }), []);
});

test('variables over the tree work inside rules, and a conflict in the extent is raised', () => {
  const modules = ['package a.b\np := 1', 'package a.c\np := 2', 'package t\ns contains v if { v := data.a[_].p }'];
  assert.deepEqual(rows(modules, 'data.t.s = v'), [{ v: [1, 2] }]);
  assert.throws(
    () => rego({ modules: ['package a.b\np := 1\np := 2'], query: 'data.a[k] = v' }),
    (err) => err.code === 'eval_conflict_error' && err.message.startsWith('rule data.a.b.p produced conflicting'),
  );
  const object = ['package a\np["x"] := 1\np[k] := 2 if { k := "x" }'];
  assert.throws(() => rego({ modules: object, query: 'data.a[j] = v' }),
    (err) => err.code === 'eval_conflict_error' && err.message === 'object keys must be unique');
});

test('the same variable twice, and base data beside the rules', () => {
  assert.deepEqual(rows(['package a.b\nb := 2'], 'data.a[k][k] = v'), [{ k: 'b', v: 2 }]);
  assert.deepEqual(rows(['package a.b\np := 1'], 'data.a[k] = v', { data: '{"a":{"z":9}}' }),
    [{ k: 'b', v: { p: 1 } }, { k: 'z', v: 9 }]);
  assert.deepEqual(rows([], 'data.x[k]["1"] = v', { data: '{"x":{"a":[10,20]}}' }), [{ k: 'a', v: 20 }]);
});
