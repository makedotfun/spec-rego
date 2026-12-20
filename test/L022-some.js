// L022-some: declared locals (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const rows = (opts) => JSON.parse(rego(opts)).map((row) => row.bindings ?? {});

test('a declaration binds nothing; a later unification binds', () => {
  assert.deepEqual(rows({ query: 'some x; x = 1' }), [{ x: 1 }]);
  assert.deepEqual(rows({ query: 'some x, y; x = 1; y = x + 1' }), [{ x: 1, y: 2 }]);
  assert.deepEqual(rows({ query: 'some x; x = input[_]', input: '[1, 2]' }), [{ x: 1 }, { x: 2 }]);
});

test('a declared local shadows a rule of the same name', () => {
  const modules = ['package test\nx := 1\np := x if { some x; x = 2 }'];
  assert.deepEqual(rows({ modules, query: 'data.test.p' }), [{}]);
  assert.deepEqual(JSON.parse(rego({ modules, query: 'data.test.p = v' }))[0].bindings, { v: 2 });
});

test('the fixpoint: a declared variable compared with a term mentioning it', () => {
  const modules = ['package test\np := foo if { some foo; foo == input.foos[foo] }'];
  assert.deepEqual(rows({ modules, query: 'data.test.p = x', input: '{"foos": [2, 1, 0]}' }), [{ x: 1 }]);
  assert.deepEqual(rows({ modules, query: 'data.test.p = x', input: '{"foos": ["foo"]}' }), []);
});

test('some-in is handed over, patterns included', () => {
  assert.deepEqual(rows({ query: 'some x in [1, 2]' }), [{ x: 1 }, { x: 2 }]);
  assert.deepEqual(rows({ query: 'some k, v in {"a": 1}' }), [{ k: 'a', v: 1 }]);
  assert.deepEqual(rows({ query: 'some {"foo": x} in [{"foo": 1}]' }), [{ x: 1 }]);
  assert.deepEqual(rows({ query: 'some [a, b] in [[1, 2]]' }), [{ a: 1, b: 2 }]);
});

test('declaring twice or assigning after declaring is a compile error', () => {
  for (const query of ['some x; some x', 'some x; x := 1', 'x := 1; some x']) {
    assert.throws(() => rego({ query }), (e) => e.code === 'rego_compile_error', query);
  }
});
