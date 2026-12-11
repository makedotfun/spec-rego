// L068-walk: walk, every [path, value] of a document (DESIGN.md "Leaves"). Expected outcomes are
// OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

// Result rows come back in canonical order, so pairs are compared sorted.
const sorted = (rows) => rows.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
const pairs = (query, input) => sorted(JSON.parse(rego({ query, input: JSON.stringify(input) }))
  .map((row) => row.bindings.p));

test('a scalar walks to itself at the empty path', () => {
  assert.deepEqual(pairs('walk(input, p)', 1), [[[], 1]]);
  assert.deepEqual(pairs('walk(input, p)', 'x'), [[[], 'x']]);
  assert.deepEqual(pairs('walk(input, p)', null), [[[], null]]);
});

test('arrays by index, objects by key, depth-first', () => {
  assert.deepEqual(pairs('walk(input, p)', [1, [2, 3]]), sorted([
    [[], [1, [2, 3]]],
    [[0], 1],
    [[1], [2, 3]],
    [[1, 0], 2],
    [[1, 1], 3],
  ]));
  assert.deepEqual(pairs('walk(input, p)', { b: 1, a: { c: 2 } }), sorted([
    [[], { a: { c: 2 }, b: 1 }],
    [['a'], { c: 2 }],
    [['a', 'c'], 2],
    [['b'], 1],
  ]));
});

test('a set element is its own path step', () => {
  const out = JSON.parse(rego({
    modules: ['package test\n\np contains pair if {\n\twalk({[1, 2]}, pair)\n}\n'],
    query: 'data.test.p = x',
  }));
  assert.deepEqual(out[0].bindings.x, [
    [[], [[1, 2]]],
    [[[1, 2]], [1, 2]],
    [[[1, 2], 0], 1],
    [[[1, 2], 1], 2],
  ]);
});

test('the path may be discarded', () => {
  const out = JSON.parse(rego({ query: 'walk(input, [_, v])', input: '{"a":[1,2]}' }));
  assert.deepEqual(sorted(out.map((row) => row.bindings.v)), sorted([{ a: [1, 2] }, [1, 2], 1, 2]));
});
