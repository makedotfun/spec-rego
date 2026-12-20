// L022-some: `some x, y` declared locals and their scope (DESIGN.md "Leaves").
// Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bindings = (query, extra = {}) => JSON.parse(rego({ query, ...extra }))
  .map((row) => JSON.stringify(row.bindings ?? {}));

const rule = (body) => rego({ modules: [`package test\n\np := x if {\n${body}\n}\n`], query: 'data.test.p = x' });

const error = (query, extra = {}) => {
  try {
    rego({ query, ...extra });
  } catch (e) {
    return `${e.code}: ${e.message}`;
  }
  return 'no error';
};

test('declared locals bind in later literals', () => {
  assert.deepEqual(bindings('some x, y; x = 1; y = 2'), ['{"x":1,"y":2}']);
  assert.deepEqual(bindings('some x; x = [1, 2][_]'), ['{"x":1}', '{"x":2}']);
  assert.deepEqual(bindings('some a, b, c; a = b; b = c; c = 3'), ['{"a":3,"b":3,"c":3}']);
});

test('the fixpoint: a declared local indexing by itself', () => {
  const rows = JSON.parse(rule('\tsome foo\n\tfoo == [2, 1, 0][foo]\n\tx := foo'));
  assert.deepEqual(rows.map((row) => row.bindings), [{ x: 1 }]);
  assert.deepEqual(JSON.parse(rule('\tsome foo\n\tfoo == ["foo"][foo]\n\tx := foo')), []);
});

test('a declared root document is a local', () => {
  assert.deepEqual(bindings('some input; input = 1'), ['{"input":1}']);
});

test('membership patterns still read as some-in', () => {
  assert.deepEqual(bindings('some {"foo": x} in [{"foo": 3}]'), ['{"x":3}']);
  assert.deepEqual(bindings('some "a", v in {"a": 1}'), ['{"v":1}']);
});

test('declaration errors, in OPA words', () => {
  assert.match(error('some x, x; x = 1'), /var x declared above/);
  assert.match(error('some x; some x; x = 1'), /var x declared above/);
  assert.match(error('x := 1; some x; x = 2'), /var x assigned above/);
  assert.match(error('some x; x := 1'), /var x declared above/);
  assert.match(error('some x'), /declared var x unused/);
  assert.match(error('some _; true'), /declared var _ unused/);
});

test('only variables may be declared', () => {
  assert.match(error('some 1'), /^rego_parse_error/);
  assert.match(error('some x, 1; x = 1'), /^rego_parse_error/);
  assert.match(error('some f(x)'), /^rego_parse_error/);
  assert.match(error('not some x; x = 1'), /^rego_parse_error/);
});

test('== in a query is not rewritten; unsafe stays unsafe', () => {
  assert.deepEqual(bindings('some foo; foo == [2, 1, 0][foo]'), []);
  assert.match(error('some x; x == 1'), /var x is unsafe/);
});
