// L024-some-in: `some x in xs` and `some k, v in xs`, iteration with patterns (DESIGN.md
// "Leaves"). Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bindings = (query, extra = {}) => JSON.parse(rego({ query, ...extra }))
  .map((row) => JSON.stringify(row.bindings ?? {}));

test('iteration over arrays, objects and sets', () => {
  assert.deepEqual(bindings('some x in [3, 1, 2]'), ['{"x":1}', '{"x":2}', '{"x":3}']);
  assert.deepEqual(bindings('some k, v in ["a", "b"]'), ['{"k":0,"v":"a"}', '{"k":1,"v":"b"}']);
  assert.deepEqual(bindings('some k, v in {"b": 2, "a": 1}'), ['{"k":"a","v":1}', '{"k":"b","v":2}']);
  assert.deepEqual(bindings('some x in {"b": 2, "a": 1}'), ['{"x":1}', '{"x":2}']);
  assert.deepEqual(bindings('some x in {3, 1, 2}'), ['{"x":1}', '{"x":2}', '{"x":3}']);
  assert.deepEqual(bindings('some k, v in {3, 1}'), ['{"k":1,"v":1}', '{"k":3,"v":3}']);
  assert.deepEqual(bindings('some x in [1, 1]'), ['{"x":1}', '{"x":1}']);
});

test('no pairs: empty, scalar and undefined domains', () => {
  assert.deepEqual(bindings('some x in []'), []);
  assert.deepEqual(bindings('some k, v in {}'), []);
  assert.deepEqual(bindings('some x in set()'), []);
  assert.deepEqual(bindings('some x in 5'), []);
  assert.deepEqual(bindings('some x in "abc"'), []);
  assert.deepEqual(bindings('some x in null'), []);
  assert.deepEqual(bindings('some x in input.xs', { input: '{}' }), []);
});

test('patterns as key and value', () => {
  assert.deepEqual(bindings('some [a, b] in [[1, 2], [3]]'), ['{"a":1,"b":2}']);
  assert.deepEqual(bindings('some {"a": a} in [{"a": 1}, {"b": 2}]'), ['{"a":1}']);
  assert.deepEqual(bindings('some "foo" in ["foo", "bar"]'), ['{}']);
  assert.deepEqual(bindings('some "foo" in ["bar"]'), []);
  assert.deepEqual(bindings('some "a", v in {"a": 1, "b": 2}'), ['{"v":1}']);
  assert.deepEqual(bindings('some k, 2 in {"a": 1, "b": 2}'), ['{"k":"b"}']);
  assert.deepEqual(bindings('some {"a": a}, v in {{"a": 1}: "x"}'), ['{"a":1,"v":"x"}']);
  assert.deepEqual(bindings('some x, x in {10, 20}'), ['{"x":10}', '{"x":20}']);
  assert.deepEqual(bindings('some x, x in [10, 20]'), []);
  assert.deepEqual(bindings('some _, v in {"a": 1}'), ['{"v":1}']);
});

test('domains from documents and locals, then filtering', () => {
  assert.deepEqual(bindings('some x in input', { input: '[1, 2]' }), ['{"x":1}', '{"x":2}']);
  assert.deepEqual(bindings('xs := [1, 2]; some x in xs; x == 2'), ['{"x":2,"xs":[1,2]}']);
  assert.deepEqual(bindings('some k, v in {"a": [1, 2]}; some x in v'),
    ['{"k":"a","v":[1,2],"x":1}', '{"k":"a","v":[1,2],"x":2}']);
});

test('in rules', () => {
  const modules = ['package test\n\np contains x if {\n\tsome x in [1, 2, 3]\n}\n'];
  assert.deepEqual(bindings('data.test.p = x', { modules }), ['{"x":[1,2,3]}']);
  const object = ['package test\n\np[k] := v if {\n\tsome k, v in {"a": 1, "b": 2}\n}\n'];
  assert.deepEqual(bindings('data.test.p = x', { modules: object }), ['{"x":{"a":1,"b":2}}']);
});

const outcome = (query, extra = {}) => {
  try {
    return bindings(query, extra);
  } catch (error) {
    return `${error.code}: ${error.message}`;
  }
};

test('a pattern matching no member of a dynamic domain is undefined, not an error', () => {
  const input = '{"xs":[[1],[2]],"o":{"a":[1,2,3],"b":[1]}}';
  assert.deepEqual(bindings('some [a, b] in input.xs', { input }), []);
  assert.deepEqual(bindings('some {"a": a} in input.xs', { input }), []);
  assert.deepEqual(bindings('some "a", [x, y] in input.o', { input }), []);
  assert.deepEqual(bindings('some [a, b] in data.xs', { data: '{"xs":[[1]]}' }), []);
  assert.deepEqual(bindings('xs := input.xs; some [a, b] in xs', { input }), []);
  assert.deepEqual(bindings('some [a, b] in input.xs', { input: '{"xs":[[1,2],[3]]}' }),
    ['{"a":1,"b":2}']);
});

test('a pattern that can never match a typed domain is a match error', () => {
  const matchError = 'rego_type_error: match error';
  assert.equal(outcome('some [a, b] in [[1], [2]]'), matchError);
  assert.equal(outcome('some [a, b] in [[1], [2, 3, 4]]'), matchError);
  assert.equal(outcome('some {"a": a} in [{"b": 2}]'), matchError);
  assert.equal(outcome('some {"a": a} in [{"a": 1, "b": 2}]'), matchError);
  assert.equal(outcome('some "a" in [1, 2]'), matchError);
  assert.equal(outcome('some [a, "x"] in [[1, 2]]'), matchError);
  assert.equal(outcome('some "a", v in {1: "x"}'), matchError);
  assert.equal(outcome('some k, "a" in {"x": 1}'), matchError);
  assert.equal(outcome('xs := [[1]]; some [a, b] in xs'), matchError);
  assert.equal(outcome('xs = [[1]]; some [a, b] in xs'), matchError);
  assert.equal(outcome('some [a, b] in [x | x := [1]]'), matchError);
  const modules = ['package test\n\nxs := [[1]]\n\np := a if {\n\tsome [a, b] in xs\n}\n'];
  assert.equal(outcome('data.test.p = x', { modules }), matchError);
  const fn = ['package test\n\nf(x) := [[x]]\n\np := a if {\n\tsome [a, b] in f(1)\n}\n'];
  assert.equal(outcome('data.test.p = x', { modules: fn }), matchError);
});

test('a typed domain one of whose members fits is no match error', () => {
  assert.deepEqual(bindings('some [a, b] in [[1, 2], [3]]'), ['{"a":1,"b":2}']);
  assert.deepEqual(bindings('some "a" in ["a", 1]'), ['{}']);
  assert.deepEqual(bindings('some [a, b] in []'), []);
  assert.deepEqual(bindings('some "z", v in {"a": 1}'), []);
  assert.deepEqual(bindings('some 5, v in [1, 2]'), []);
});
