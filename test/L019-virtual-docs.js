// L019-virtual-docs: a package as an object, variables in refs over the rule tree, dynamic dispatch.
// Expected bindings are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const rows = (query, extra = {}) => JSON.parse(rego({ query, ...extra })).map((row) => row.bindings);

test('a ref that stops above rules answers the extent of the package', () => {
  const modules = ['package a.b\np := 1\nq := 2 if { false }\nr contains 3\ns[k] := k if { k := "x" }\nf(t) := t'];
  assert.deepEqual(rows('data.a = x', { modules }), [{ x: { b: { p: 1, r: [3], s: { x: 'x' } } } }]);
  assert.deepEqual(rows('data = x', { modules: ['package a.b\np := 1', 'package c\nq := 2'] }),
    [{ x: { a: { b: { p: 1 } }, c: { q: 2 } } }]);
  assert.deepEqual(rows('data.test = x', { modules: ['package test'] }), [{ x: {} }]);
  assert.deepEqual(rows('data.a = x', { modules: ['package a.b\np := 1 if { false }'] }), [{ x: { b: {} } }]);
});

test('an unbound variable segment iterates the extent, nested packages included', () => {
  const modules = ['package a.b\np := 1\nq := 2'];
  assert.deepEqual(rows('data.a[k] = x', { modules }), [{ k: 'b', x: { p: 1, q: 2 } }]);
  assert.deepEqual(rows('data.a[k][j] = x', { modules }), [{ j: 'p', k: 'b', x: 1 }, { j: 'q', k: 'b', x: 2 }]);
  assert.deepEqual(rows('data[k] = x', { modules: ['package a\np := 1', 'package b.c\nq := 2'] }),
    [{ k: 'a', x: { p: 1 } }, { k: 'b', x: { c: { q: 2 } } }]);
  assert.deepEqual(rows('data.test[k] = x', { modules: ['package test\nz := 1\na := 2'] }),
    [{ k: 'a', x: 2 }, { k: 'z', x: 1 }]);
});

test('dynamic dispatch: the variable segment chooses the package or rule', () => {
  const modules = ['package a\np := 1', 'package b\np := 2'];
  assert.deepEqual(rows('data[k].p = x', { modules }), [{ k: 'a', x: 1 }, { k: 'b', x: 2 }]);
  assert.deepEqual(rows('data.test.q = x', {
    modules: [...modules, 'package test\nq := data[input.k].p'],
    input: '{"k":"b"}',
  }), [{ x: 2 }]);
  assert.deepEqual(rows('data.test[k] = 2', { modules: ['package test\np := 1\nq := 2'] }), [{ k: 'q' }]);
});

test('functions and undefined rules are left out of the iteration', () => {
  const modules = ['package a.b\nf(t) := t\np := 1 if { false }\nq := 2\ndefault r := 3'];
  assert.deepEqual(rows('data.a[k] = x', { modules }), [{ k: 'b', x: { q: 2, r: 3 } }]);
  assert.deepEqual(rows('data.a.b[k] = x', { modules }), [{ k: 'q', x: 2 }, { k: 'r', x: 3 }]);
});

test('set and object rules under a variable segment', () => {
  const modules = ['package a.b\ns contains 1\ns contains 2\no[k] := v if { k := "x"; v := 9 }'];
  assert.deepEqual(rows('data.a[k] = x', { modules }), [{ k: 'b', x: { o: { x: 9 }, s: [1, 2] } }]);
  assert.deepEqual(rows('data.a.b.s[k] = x', { modules }), [{ k: 1, x: 1 }, { k: 2, x: 2 }]);
  assert.deepEqual(rows('data.a.b.o[k] = x', { modules }), [{ k: 'x', x: 9 }]);
});

test('ground multi-segment heads and non-string keys iterate by their key', () => {
  assert.deepEqual(rows('data.test.a[k] = x', { modules: ['package test\na.b := 1\na.c := 2'] }),
    [{ k: 'b', x: 1 }, { k: 'c', x: 2 }]);
  assert.deepEqual(rows('data.test.a[k] = x', { modules: ['package test\na[true].b := 5\na[null].b := 6'] }),
    [{ k: null, x: { b: 6 } }, { k: true, x: { b: 5 } }]);
});

test('the base document beside the rules is iterated with them', () => {
  const modules = ['package a.b\np := 1'];
  assert.deepEqual(rows('data.a[k] = x', { modules, data: '{"a":{"z":9}}' }),
    [{ k: 'b', x: { p: 1 } }, { k: 'z', x: 9 }]);
  assert.deepEqual(rows('data[k] = x', { modules: ['package test\np := 1'], data: '{"other":5}' }),
    [{ k: 'other', x: 5 }, { k: 'test', x: { p: 1 } }]);
  assert.deepEqual(rows('data.a[k] = x', { modules, data: '{"a":{"b":{"q":9}}}' }),
    [{ k: 'b', x: { p: 1, q: 9 } }]);
});

test('a conflict under the extent is the conflict error, variable segment or not', () => {
  const modules = ['package a.b\np := 1\np := 2'];
  for (const query of ['data.a = x', 'data.a[k] = x', 'data[k] = x']) {
    assert.throws(() => rego({ modules, query }), (err) => err.code === 'eval_conflict_error'
      && err.message === 'rule data.a.b.p produced conflicting values:\n  1 at module-0.rego:2\n  2 at module-0.rego:3');
  }
});
