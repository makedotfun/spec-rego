// L027-set-compr: set comprehensions `{t | body}` (DESIGN.md "The AST", "Evaluation", "Scope"). Expected
// outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const data = '{"a":[1,2,3,4,2],"b":{"x":1,"y":2}}';
const run = (query, extra = {}) => rego({ query, data, ...extra });
const bindings = (query, extra) => JSON.parse(run(query, extra)).map((row) => JSON.stringify(row.bindings ?? {}));

test('the head term under every binding of the body, duplicates once', () => {
  assert.deepEqual(bindings('s = {x | x = data.a[_]}'), ['{"s":[1,2,3,4]}']);
  assert.deepEqual(bindings('s = {x | x = data.a[_]; x > 1}'), ['{"s":[2,3,4]}']);
  assert.deepEqual(bindings('s = {[i, v] | v = data.a[i]; i < 2}'), ['{"s":[[0,1],[1,2]]}']);
  assert.deepEqual(bindings('s = {{"k": x} | x = data.b[_]}'), ['{"s":[{"k":1},{"k":2}]}']);
  assert.deepEqual(bindings('s = {x | x = data.b[k]}'), ['{"s":[1,2]}']);
});

test('a body that never holds, or a head that is undefined, gives the empty set', () => {
  assert.deepEqual(bindings('s = {x | x = data.zzz[_]}'), ['{"s":[]}']);
  assert.deepEqual(bindings('s = {x | false}'), ['{"s":[]}']);
  assert.deepEqual(bindings('s = {1 | input}'), ['{"s":[]}']);
  assert.deepEqual(bindings('s = {input.x | true}'), ['{"s":[]}']);
});

test('closure: a variable bound around the comprehension is seen inside it', () => {
  assert.deepEqual(bindings('y = 1; s = {y | y = 1}'), ['{"s":[1],"y":1}']);
  assert.deepEqual(bindings('y = 1; s = {y | y = 2}'), ['{"s":[],"y":1}']);
  assert.deepEqual(bindings('y = 2; s = {x | x = data.a[_]; x > y}'), ['{"s":[3,4],"y":2}']);
});

test('bindings made inside do not leak, and declared locals shadow', () => {
  assert.deepEqual(bindings('s = {x | x = data.a[_]}; x = 9'), ['{"s":[1,2,3,4],"x":9}']);
  assert.deepEqual(bindings('x = 1; s = {x | x := 2}'), ['{"s":[2],"x":1}']);
  assert.deepEqual(bindings('x = 1; s = {y | x := x; y = x}'), ['{"s":[1],"x":1}']);
  assert.deepEqual(bindings('s = {y | [x, y] := [1, 2]}'), ['{"s":[2]}']);
  assert.deepEqual(bindings('x = 1; s = {y | some x; x = 2; y = x}'), ['{"s":[2],"x":1}']);
  assert.deepEqual(bindings('x = 1; s = {y | some x in [2, 3]; y = x}'), ['{"s":[2,3],"x":1}']);
});

test('nested and embedded comprehensions', () => {
  assert.deepEqual(bindings('s = {x | x = {z | z = data.a[_]}[_]; x > 1}'), ['{"s":[2,3,4]}']);
  assert.deepEqual(bindings('s = {{x | x = data.a[_]}}'), ['{"s":[[1,2,3,4]]}']);
  assert.deepEqual(bindings('xs = [{x | x = data.a[_]}]; s = xs[0]'), ['{"s":[1,2,3,4],"xs":[[1,2,3,4]]}']);
  assert.deepEqual(bindings('s := {x | x = data.a[_]}; s[_] = y; y == 3'), ['{"s":[1,2,3,4],"y":3}']);
});

test('in a rule, and as a default', () => {
  const modules = ['package test\n\np := {x | x = data.a[_]; x > 2}\n\ndefault q := {x | x = data.b[_]}\n'];
  assert.deepEqual(bindings('data.test.p = s; data.test.q = t', { modules }), ['{"s":[3,4],"t":[1,2]}']);
});

test('an empty body and a comma-separated body are parse errors', () => {
  for (const query of ['s = {x | }', 's = {x | x = 1, y = 2}']) {
    assert.throws(() => run(query), (err) => err.name === 'RegoError' && err.code === 'rego_parse_error');
  }
});
