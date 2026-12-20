// L022-some: `some x, y` declared locals (DESIGN.md "Leaves"). Expected
// outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bindings = (query, extra = {}) => JSON.parse(rego({ query, ...extra }))
  .map((row) => JSON.stringify(row.bindings ?? {}));

test('a declaration binds nothing and holds once', () => {
  assert.deepEqual(bindings('some x; x := 1'), ['{"x":1}']);
  assert.deepEqual(bindings('some x, y; x := 1; y := 2'), ['{"x":1,"y":2}']);
  assert.deepEqual(bindings('some x, y, z; x := 1; y := 2; z := 3'), ['{"x":1,"y":2,"z":3}']);
});

test('declared locals iterate through later literals', () => {
  assert.deepEqual(bindings('some x; [1, 2, 3][x] == 2'), ['{"x":1}']);
  assert.deepEqual(bindings('some foo; foo == input.foos[foo]', { input: '{"foos":[2,1,0]}' }),
    ['{"foo":1}']);
  assert.deepEqual(bindings('some foo; foo == input.foos[foo]', { input: '{"foos":["foo"]}' }), []);
});

test('a declaration shadows an outer name of the same spelling', () => {
  const modules = ['package test\n\np := x if {\n\tx := 1\n\tq\n}\n\nq if {\n\tsome x\n\tx := 2\n}\n'];
  assert.deepEqual(bindings('data.test.p = x', { modules }), ['{"x":1}']);
});

test('some … in still reads as iteration, patterns included', () => {
  assert.deepEqual(bindings('some x in [3, 1, 2]'), ['{"x":1}', '{"x":2}', '{"x":3}']);
  assert.deepEqual(bindings('some k, v in ["a", "b"]'), ['{"k":0,"v":"a"}', '{"k":1,"v":"b"}']);
  assert.deepEqual(bindings('some {"a": a} in [{"a": 1}, {"b": 2}]'), ['{"a":1}']);
});

test('only variables may be declared', () => {
  for (const query of ['some 1', 'some "x"', 'some [x]', 'some input.x', 'some x, 1', 'some x,']) {
    assert.throws(() => rego({ query }), (err) => err.code === 'rego_parse_error', query);
  }
});
