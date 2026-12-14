// L019-virtual-docs: virtual documents and extent (DESIGN.md "Rules and documents"). Outcomes match OPA v1.23.0.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const evalCanonical = (modules, query, data) => JSON.parse(rego({ modules, query, data }));

test('root data and nested packages enumerate with unbound variables', () => {
  const res = evalCanonical(['package a\np := 1', 'package b\nq := 2'], 'data[x]');
  assert.deepEqual(res.map((r) => [r.bindings.x, r.expressions[0].value]), [
    ['a', { p: 1 }],
    ['b', { q: 2 }],
  ]);
  const stepped = evalCanonical(['package a\np := 1', 'package b\np := 2'], 'data[x].p');
  assert.deepEqual(stepped.map((r) => [r.bindings.x, r.expressions[0].value]), [
    ['a', 1],
    ['b', 2],
  ]);
  const nested = evalCanonical(['package a.b\np := 1', 'package a.c\nq := 2'], 'data.a[x]');
  assert.deepEqual(nested.map((r) => [r.bindings.x, r.expressions[0].value]), [
    ['b', { p: 1 }],
    ['c', { q: 2 }],
  ]);
});

test('mixed base and virtual documents merge cleanly at every depth', () => {
  const mixed = evalCanonical(
    ['package test\np := 1', 'package test.sub\nq := 2'],
    'data.test[x]',
    JSON.stringify({ test: { b: 3 } }),
  );
  assert.deepEqual(mixed.map((r) => [r.bindings.x, r.expressions[0].value]), [
    ['b', 3],
    ['p', 1],
    ['sub', { q: 2 }],
  ]);
  const deep = evalCanonical(
    ['package test\np.x := 1\np.y.z := 2'],
    'data.test.p[k]',
    JSON.stringify({ test: { p: { y: { w: 3 } } } }),
  );
  assert.deepEqual(deep.map((r) => [r.bindings.k, r.expressions[0].value]), [
    ['x', 1],
    ['y', { w: 3, z: 2 }],
  ]);
  const boundStep = evalCanonical(
    ['package test.sub\nx := 1'],
    'k = "sub"; data.test[k][m]',
    JSON.stringify({ test: { sub: { y: 2 } } }),
  );
  assert.deepEqual(boundStep.map((r) => [r.bindings.m, r.expressions[1].value]), [
    ['x', 1],
    ['y', 2],
  ]);
});

test('undefined rules are omitted, empty subpackages yield {}, and sibling conflicts stay lazy', () => {
  const undefRule = evalCanonical(
    ['package a\np := 1 if { false }', 'package b\nq := 2'],
    'data[x]',
  );
  assert.deepEqual(undefRule.map((r) => [r.bindings.x, r.expressions[0].value]), [
    ['a', {}],
    ['b', { q: 2 }],
  ]);
  const skipUndef = evalCanonical(
    ['package test\np := 1 if { false }\nq := 2'],
    'data.test[x]',
    JSON.stringify({ test: { b: 3 } }),
  );
  assert.deepEqual(skipUndef.map((r) => [r.bindings.x, r.expressions[0].value]), [
    ['b', 3],
    ['q', 2],
  ]);
  const lazy = evalCanonical(
    ['package a\np := 1\nq := 1 if { true }\nq := 2 if { true }', 'package b\np := 2'],
    'data[x].p',
  );
  assert.deepEqual(lazy.map((r) => [r.bindings.x, r.expressions[0].value]), [
    ['a', 1],
    ['b', 2],
  ]);
});
