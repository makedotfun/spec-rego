import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const rowsOf = (query, setup = {}) => JSON.parse(rego({ query, ...setup }));
const bindingsOf = (query, setup) => rowsOf(query, setup).map(({ bindings }) => bindings);
const valuesOf = (query, setup) => rowsOf(query, setup).map(({ expressions }) => expressions.at(-1).value);

test('a package extent omits undefined rules and functions', () => {
  const modules = ['package app\np := 1 if false\nf(x) := x\nq := 2\n'];
  assert.deepEqual(valuesOf('data.app', { modules }), [{ q: 2 }]);
});

test('a package extent keeps empty partial documents', () => {
  const modules = ['package app\np contains 1 if false\nq[k] := 1 if { k := "a"; false }\n'];
  assert.deepEqual(valuesOf('data.app', { modules }), [{ p: [], q: {} }]);
});

test('variable segments iterate packages at the root and below', () => {
  const modules = ['package a.b\np := 1\n', 'package a.c\nq := 2\n'];
  assert.deepEqual(bindingsOf('data[k] = v', { modules }), [{ k: 'a', v: { b: { p: 1 }, c: { q: 2 } } }]);
  assert.deepEqual(bindingsOf('data.a[k] = v', { modules }), [
    { k: 'b', v: { p: 1 } },
    { k: 'c', v: { q: 2 } },
  ]);
  assert.deepEqual(bindingsOf('data.a[x][y] = v', { modules }), [
    { v: 1, x: 'b', y: 'p' },
    { v: 2, x: 'c', y: 'q' },
  ]);
});

test('dynamic dispatch reads only the named rule of each package', () => {
  const modules = ['package app.bad\nx := 1\nx := 2\n', 'package app.ok\ny := 3\n'];
  assert.deepEqual(bindingsOf('v = data.app[k].y', { modules }), [{ k: 'ok', v: 3 }]);
});

test('variable segments merge base and virtual keys', () => {
  const modules = ['package app\np := 1\n'];
  const setup = { modules, data: '{"app":{"z":9},"top":8}' };
  assert.deepEqual(bindingsOf('data.app[k] = v', setup), [{ k: 'p', v: 1 }, { k: 'z', v: 9 }]);
  assert.deepEqual(bindingsOf('data[k] = v', setup), [
    { k: 'app', v: { p: 1, z: 9 } },
    { k: 'top', v: 8 },
  ]);
});
