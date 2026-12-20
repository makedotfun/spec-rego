import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const rowsOf = (query, setup = {}) => JSON.parse(rego({ query, ...setup }));
const bindingsOf = (query, setup) => rowsOf(query, setup).map(({ bindings }) => bindings);
const valueOf = (query, setup) => rowsOf(query, setup)[0].expressions.at(-1).value;

const nested = { modules: ['package a.b\np := 9\n'], data: '{"a":{"b":{"x":1,"y":2},"c":3}}' };
const merged = { modules: ['package a\np := 2\n'], data: '{"a":{"base":1},"z":0}' };

test('a package extent merges base data at every depth', () => {
  assert.deepEqual(valueOf('data', nested), { a: { b: { p: 9, x: 1, y: 2 }, c: 3 } });
  assert.deepEqual(valueOf('data.a', nested), { b: { p: 9, x: 1, y: 2 }, c: 3 });
  assert.deepEqual(valueOf('data.a.b', nested), { p: 9, x: 1, y: 2 });
});

test('a variable segment iterates base and virtual keys together', () => {
  assert.deepEqual(bindingsOf('data.a[k] = v', merged), [{ k: 'base', v: 1 }, { k: 'p', v: 2 }]);
  assert.deepEqual(bindingsOf('data[k] = v', merged), [{ k: 'a', v: { base: 1, p: 2 } }, { k: 'z', v: 0 }]);
  assert.deepEqual(bindingsOf('data.a[k] = v', nested), [
    { k: 'b', v: { p: 9, x: 1, y: 2 } },
    { k: 'c', v: 3 },
  ]);
  assert.deepEqual(bindingsOf('data.a.b[k] = v', nested), [
    { k: 'p', v: 9 },
    { k: 'x', v: 1 },
    { k: 'y', v: 2 },
  ]);
});

test('iteration continues into the merged child document', () => {
  const setup = { modules: ['package a\np := {"q":2}\n'], data: '{"a":{"base":{"q":1}}}' };
  assert.deepEqual(bindingsOf('data.a[k].q = v', setup), [{ k: 'base', v: 1 }, { k: 'p', v: 2 }]);
  assert.deepEqual(bindingsOf('data.a[_] = v', merged), [{ v: 1 }, { v: 2 }]);
});

test('an undefined rule leaves no key, its base siblings stand', () => {
  const setup = { modules: ['package a\np := 2 if { false }\nq := 3\n'], data: '{"a":{"base":1}}' };
  assert.deepEqual(valueOf('data.a', setup), { base: 1, q: 3 });
  assert.deepEqual(bindingsOf('data.a[k] = v', setup), [{ k: 'base', v: 1 }, { k: 'q', v: 3 }]);
});

test('partial rules merge with base siblings', () => {
  const set = { modules: ['package a\np contains 1\np contains 2\n'], data: '{"a":{"base":1}}' };
  assert.deepEqual(valueOf('data.a', set), { base: 1, p: [1, 2] });
  const object = { modules: ['package a\np["x"] := 1\n'], data: '{"a":{"base":1}}' };
  assert.deepEqual(valueOf('data.a', object), { base: 1, p: { x: 1 } });
  assert.deepEqual(bindingsOf('data.a[k] = v', object), [{ k: 'base', v: 1 }, { k: 'p', v: { x: 1 } }]);
});

test('a ground multi-segment head merges over its base prefix', () => {
  const setup = { modules: ['package a\np.q := 1\n'], data: '{"a":{"p":{"r":2}}}' };
  assert.deepEqual(valueOf('data.a.p', setup), { q: 1, r: 2 });
  assert.deepEqual(bindingsOf('data.a.p[k] = v', setup), [{ k: 'q', v: 1 }, { k: 'r', v: 2 }]);
});

test('an empty package over a base value is that value', () => {
  const scalar = { modules: ['package a.b\n'], data: '{"a":{"b":5}}' };
  assert.equal(valueOf('data.a.b', scalar), 5);
  assert.deepEqual(valueOf('data.a', scalar), { b: 5 });
  const array = { modules: ['package a.b\n'], data: '{"a":{"b":[10,20]}}' };
  assert.deepEqual(bindingsOf('data.a.b[k] = v', array), [{ k: 0, v: 10 }, { k: 1, v: 20 }]);
});

test('a package over a non-object base value is its own extent', () => {
  const setup = { modules: ['package a\np := 1\n'], data: '{"a":[10,20]}' };
  assert.deepEqual(valueOf('data.a', setup), { p: 1 });
  assert.deepEqual(bindingsOf('data.a[k] = v', setup), [{ k: 'p', v: 1 }]);
});

test('a function leaves the base value at its name standing', () => {
  const setup = { modules: ['package a\nf(x) := x + 1\nq := 2\n'], data: '{"a":{"f":5,"g":1}}' };
  assert.deepEqual(valueOf('data.a', setup), { f: 5, g: 1, q: 2 });
  assert.deepEqual(bindingsOf('data.a[k] = v', setup), [
    { k: 'f', v: 5 },
    { k: 'g', v: 1 },
    { k: 'q', v: 2 },
  ]);
});

test('other rules read the merged document', () => {
  const modules = ['package a\np := 2\n', 'package x\nq := data.a\nr contains k if { data.a[k] }\n'];
  const setup = { modules, data: '{"a":{"base":1}}' };
  assert.deepEqual(valueOf('data.x.q', setup), { base: 1, p: 2 });
  assert.deepEqual(valueOf('data.x.r', setup), ['base', 'p']);
});

test('base data at a rule path is still the conflicting-rule error', () => {
  assert.throws(
    () => rego({ modules: ['package a\np := 2\n'], data: '{"a":{"p":10}}', query: 'data.a' }),
    (err) => err.code === 'rego_compile_error' && err.message === 'conflicting rule for data path a/p found',
  );
});
