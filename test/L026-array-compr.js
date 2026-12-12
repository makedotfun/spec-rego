// L026-array-compr: array comprehensions `[t | body]`. Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const input = '{"xs":[3,1,3],"o":{"b":2,"a":1}}';
const run = (query) => rego({ query, input });
const bindings = (query) => JSON.parse(run(query)).map((row) => row.bindings ?? {});

test('the head term under each solution of the body, in order, duplicates kept', () => {
  assert.deepEqual(bindings('x := [y | y = input.xs[_]]'), [{ x: [3, 1, 3] }]);
  assert.deepEqual(bindings('x := [y | y = input.xs[_]; y > 1]'), [{ x: [3, 3] }]);
  assert.deepEqual(bindings('x := [[y, z] | y = [1, 2][_]; z = [9, 8][_]]'), [{ x: [[1, 9], [1, 8], [2, 9], [2, 8]] }]);
  assert.deepEqual(bindings('x := [k | input.o[k] > 1]'), [{ x: ['b'] }]);
  assert.deepEqual(bindings('x := [1 | true]'), [{ x: [1] }]);
});

test('no solution is the empty array, never undefined', () => {
  assert.deepEqual(bindings('x := [1 | false]'), [{ x: [] }]);
  assert.deepEqual(bindings('x := [y | y := input.zzz]'), [{ x: [] }]);
  assert.deepEqual(bindings('x := [y | y = 1; y = 2]'), [{ x: [] }]);
});

test('captured variables are read; declared variables shadow them and stay local', () => {
  assert.deepEqual(bindings('a := 10; x := [a | true]'), [{ a: 10, x: [10] }]);
  assert.deepEqual(bindings('a := 10; x := [a | a := 2]; y := a'), [{ a: 10, x: [2], y: 10 }]);
  assert.deepEqual(bindings('a := 10; x := [a | a := a]'), [{ a: 10, x: [10] }]);
  assert.deepEqual(bindings('a := 1; x := [a | some a; a = 2]'), [{ a: 1, x: [2] }]);
  assert.deepEqual(bindings('x := [y | y := 1]; z := 2'), [{ x: [1], z: 2 }]);
});

test('nested comprehensions and comprehensions inside collections', () => {
  assert.deepEqual(bindings('x := [ys | ys := [y | y = [1, 2][_]]]'), [{ x: [[1, 2]] }]);
  assert.deepEqual(bindings('x := {"a": [y | y = input.xs[_]]}'), [{ x: { a: [3, 1, 3] } }]);
  assert.deepEqual(bindings('x := {[y | y = [1, 2][_]]}'), [{ x: [[1, 2]] }]);
});

test('unification against a comprehension', () => {
  assert.deepEqual(bindings('[x | x := 1] = [1]'), [{}]);
  assert.deepEqual(bindings('[foo] = [x | x := 1]'), [{ foo: 1 }]);
  assert.deepEqual(bindings('[x | x := 1] = [2]'), []);
});

test('an empty body is a parse error', () => {
  assert.throws(() => run('x := [1 | ]'), (err) => err.name === 'RegoError' && err.code === 'rego_parse_error');
});
