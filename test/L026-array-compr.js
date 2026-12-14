// L026-array-compr: Array comprehensions `[t | body]` (DESIGN.md "Leaves"). Expected outcomes are
// OPA v1.23.0's: one array, always defined, the head's value under every env the body holds in, in order.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const input = '{"a":[1,2],"o":{"b":2,"a":1}}';
const run = (query, extra = {}) => rego({ query, input, ...extra });
const bindings = (query, extra = {}) => JSON.parse(run(query, extra)).map((row) => row.bindings ?? {});
const value = (query, extra = {}) => bindings(query, extra)[0]?.y;

test('the head under every env the body holds in, in order, duplicates kept', () => {
  assert.deepEqual(value('y := [x | x = [2, 1, 2][_]]'), [2, 1, 2]);
  assert.deepEqual(value('y := [[a, b] | a = [1, 2][_]; b = [3, 4][_]]'), [[1, 3], [1, 4], [2, 3], [2, 4]]);
  assert.deepEqual(value('y := [v | v = input.o[k]]'), [1, 2]);
  assert.deepEqual(value('y := [input.a[_] | true]'), [1, 2]);
  assert.deepEqual(value('y := [null | x = [1, 1][_]]'), [null, null]);
  assert.deepEqual(value('y := [false | true]'), [false]);
  assert.deepEqual(value('y := [{"a": x} | x = input.a[_]]'), [{ a: 1 }, { a: 2 }]);
});

test('undefined is an empty array, never an undefined comprehension', () => {
  assert.deepEqual(value('y := [x | false]'), []);
  assert.deepEqual(value('y := [x | x = 1; x = 2]'), []);
  assert.deepEqual(value('y := [x | x = input.missing]'), []);
  assert.deepEqual(value('y := [input.missing | true]'), []);
  assert.deepEqual(bindings('[x | x = 1] = y'), [{ y: [1] }]);
  assert.deepEqual(bindings('[x | x = 1] = [2]'), []);
});

test('captured variables agree; body variables stay inside', () => {
  assert.deepEqual(bindings('x = 1; y := [x | x = [1, 2][_]]'), [{ x: 1, y: [1] }]);
  assert.deepEqual(bindings('y := [x | x = [1, 2][_]]; x = 9'), [{ x: 9, y: [1, 2] }]);
  assert.deepEqual(bindings('a := [1, 2]; y := [x | x = a[_]; x != 1]'), [{ a: [1, 2], y: [2] }]);
});

test('a name the body declares shadows the outer variable', () => {
  assert.deepEqual(bindings('x := 1; y := [x | x := 2]'), [{ x: 1, y: [2] }]);
  assert.deepEqual(bindings('x := 1; y := [x | some x; x = 2]'), [{ x: 1, y: [2] }]);
  assert.deepEqual(bindings('x := 1; y := [x | some x in [2, 3]]'), [{ x: 1, y: [2, 3] }]);
  assert.deepEqual(bindings('x := 9; y := [x | [x, z] := [1, 2]]'), [{ x: 9, y: [1] }]);
  // The right side of a `:=` still sees the outer variable; the head sees the local.
  assert.deepEqual(bindings('x := 10; y := [z | z := x; x := 2]'), [{ x: 10, y: [10] }]);
  assert.deepEqual(value('y := [x | x := input.a[_]]'), [1, 2]);
});

test('nested comprehensions keep their scopes apart', () => {
  assert.deepEqual(value('y := [[z | z = [1, 2][_]] | true]'), [[1, 2]]);
  assert.deepEqual(bindings('x := 1; y := [[x | x := 2] | x := 3]'), [{ x: 1, y: [[2]] }]);
  assert.deepEqual(value('y := [w | x = [z | z = input.a[_]]; w = x[_]]'), [1, 2]);
});

test('in rules: a head value, a default, a function argument captured', () => {
  const modules = ['package t\np := [x | x = input.a[_]]\ndefault q := [x | x = 1]\nf(a) := [b | b := a]'];
  assert.deepEqual(bindings('data.t.p = x', { modules }), [{ x: [1, 2] }]);
  assert.deepEqual(bindings('data.t.q = x', { modules }), [{ x: [1] }]);
  assert.deepEqual(bindings('data.t.f(5) = x', { modules }), [{ x: [5] }]);
});

test('the union operator is not a comprehension', () => {
  // `[a | b, c]` reads as an array of the union and `c`: it parses, and only the union builtin (L049-sets,
  // not landed) or its type error answers, never a parse error or a comprehension of one element.
  assert.throws(
    () => run('y := [{1, 2} | {2, 3}, 4]'),
    (err) => err.code !== 'rego_parse_error',
  );
});

test('what does not parse', () => {
  for (const query of ['y := [x | ]', 'y := [x | x = 1;]', 'y := [x | x = 1, x = 2]']) {
    assert.throws(() => run(query), (err) => err.code === 'rego_parse_error', query);
  }
});
