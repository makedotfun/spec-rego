// L027-set-compr: set comprehensions `{t | body}` (DESIGN.md "Leaves"). Expected outcomes are
// OPA v1.23.0's, from examples/L027-set-compr.json. Draft: not yet run (see catatan progres).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (modules, query, data = '{}', input = undefined) =>
  JSON.parse(rego({ modules, query, data, input })).map((row) => row.bindings ?? {});

test('simple: head over a filtered iteration', () => {
  const modules = ['package generated\n\np := y if {\n\ty = {x | x = data.a[_]; x > 1}\n}\n'];
  assert.deepEqual(run(modules, 'data.generated.p = x', '{"a":[1,2,3,4]}'), [{ x: [2, 3, 4] }]);
});

test('nested comprehension in the body', () => {
  const modules = [
    'package generated\n\np contains i if {\n\tys = {y | x = {z | z = data.a[_]}; y = x[_]}\n'
      + '\t__local0__ = ys[i]\n\t__local0__ > 1\n}\n',
  ];
  const got = run(modules, 'data.generated.p = x', '{"a":[1,2,3,4]}');
  assert.deepEqual(got, [{ x: [2, 3, 4] }]);
});

test('embedded in array, object and set terms', () => {
  const inArray = ['package generated\n\np := xs if {\n\txs = [{x | x = data.a[_]}]\n}\n'];
  assert.deepEqual(run(inArray, 'data.generated.p = x', '{"a":[1,2,3,4]}'), [{ x: [[1, 2, 3, 4]] }]);
  const inSet = ['package generated\n\np := xs if {\n\t__local0__ = {x | x = data.a[_]}\n\txs = {__local0__}\n}\n'];
  assert.deepEqual(run(inSet, 'data.generated.p = x', '{"a":[1,2,3,4]}'), [{ x: [[1, 2, 3, 4]] }]);
});

test('closure: an outer binding of the same name does not leak in or out', () => {
  const modules = ['package generated\n\np contains x if {\n\ty = 1\n\tx = {y | y = 1}\n}\n'];
  assert.deepEqual(run(modules, 'data.generated.p = x'), [{ x: [[1]] }]);
});

test('undefined body gives the empty set', () => {
  const modules = ['package test\n\np := {1 | input}\n'];
  assert.deepEqual(run(modules, 'data.test.p = x'), [{ x: [] }]);
});

test('duplicates collapse and elements come out in OPA order', () => {
  assert.deepEqual(run([], 'x = {v | v = [3, 1, 3, 2, 1][_]}'), [{ x: [1, 2, 3] }]);
});

test('default rule value may be a set comprehension', () => {
  const modules = [
    'package generated\n\np := 1 if {\n\tfalse\n}\n\ndefault p := {x | data.a[_] = x}\n',
  ];
  assert.deepEqual(run(modules, 'data.generated.p = x', '{"a":["1","2","3","4"]}'),
    [{ x: ['1', '2', '3', '4'] }]);
});
