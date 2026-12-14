// L019-virtual-docs: virtual documents and extent (DESIGN.md "Rules and documents"). Verified against OPA v1.23.0.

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

test('handles multi-valued segments, dynamic dispatch, and array base enumeration beside virtual nodes', () => {
  const multiVal = evalCanonical(
    ['package test.sub\na := 1', 'package test.sub2\nb := 2'],
    'data.test[["sub", "sub2", "only_base"][_]][m] = v',
    JSON.stringify({ test: { sub: { x: 10 }, only_base: { z: 30 } } }),
  );
  assert.deepEqual(multiVal.map((r) => [r.bindings.m, r.bindings.v]), [
    ['a', 1],
    ['b', 2],
    ['x', 10],
    ['z', 30],
  ]);

  const nonVarUnbound = evalCanonical(
    ['package test.a\nx := 1', 'package test.b\nx := 2'],
    'data.test[["a", "b"][i]].x = v',
  );
  assert.deepEqual(nonVarUnbound.map((r) => [r.bindings.i, r.bindings.v]), [[0, 1], [1, 2]]);

  const dyn = evalCanonical(
    ['package x.k1\nrule := "hit"'],
    'data.x[input.k].rule = out',
    JSON.stringify({ x: { k2: { rule: 'base' } } }),
  );
  assert.deepEqual(dyn, []);

  const dynHit = JSON.parse(rego({
    modules: ['package x.k1\nrule := "hit"'],
    data: JSON.stringify({ x: { k2: { rule: 'base' } } }),
    input: JSON.stringify({ k: 'k1' }),
    query: 'data.x[input.k].rule = out',
  }));
  assert.equal(dynHit[0].bindings.out, 'hit');

  const arrRows = evalCanonical(
    ['package a\nx := 1'],
    'data[pkg][i] = v',
    JSON.stringify({ arr: [10, 20] }),
  );
  assert.deepEqual(arrRows.map((r) => [r.bindings.pkg, r.bindings.i, r.bindings.v]), [
    ['a', 'x', 1],
    ['arr', 0, 10],
    ['arr', 1, 20],
  ]);

  const subArrRows = evalCanonical(
    ['package test.sub\np := 1'],
    'data.test[k][i] = v',
    JSON.stringify({ test: { arr: [10, 20] } }),
  );
  assert.deepEqual(subArrRows.map((r) => [r.bindings.k, r.bindings.i, r.bindings.v]), [
    ['sub', 'p', 1],
    ['arr', 0, 10],
    ['arr', 1, 20],
  ]);

  const overlapSub = evalCanonical(
    ['package test.sub\np := 1'],
    'data.test[x]',
    JSON.stringify({ test: { sub: { a: 2 }, other: 3 } }),
  );
  assert.deepEqual(overlapSub.map((r) => [r.bindings.x, r.expressions[0].value]), [
    ['other', 3],
    ['sub', { a: 2, p: 1 }],
  ]);

  const multiWithFn = evalCanonical(
    ['package test\nf(x) := x\np := 1'],
    'data.test[["f", "p"][_]]',
  );
  assert.deepEqual(multiWithFn.map((r) => r.expressions[0].value), [1]);

  const fnWithBase = evalCanonical(
    ['package test\nf(x) := x\np := 1'],
    'data.test[x]',
    JSON.stringify({ test: { b: 2 } }),
  );
  assert.deepEqual(fnWithBase.map((r) => [r.bindings.x, r.expressions[0].value]), [
    ['b', 2],
    ['p', 1],
  ]);

  const fnWithSubpkg = evalCanonical(
    ['package test\nf(x) := x\np := 1', 'package test.sub\nq := 3'],
    'data.test[x]',
  );
  assert.deepEqual(fnWithSubpkg.map((r) => [r.bindings.x, r.expressions[0].value]), [
    ['p', 1],
    ['sub', { q: 3 }],
  ]);

  const emptyPkgs = evalCanonical(
    ['package a\n', 'package b\n'],
    'data[x]',
  );
  assert.deepEqual(emptyPkgs.map((r) => [r.bindings.x, r.expressions[0].value]), [
    ['a', {}],
    ['b', {}],
  ]);
});
