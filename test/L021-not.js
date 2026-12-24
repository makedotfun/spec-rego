// L021-not: negation `not expr`, undefined as true (DESIGN.md "Leaves"). Expected
// outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const p = (body, extra = '') => `package test\n\np if {\n${body}\n}\n${extra}`;
const holds = (modules, input) => JSON.parse(rego({ modules, input, query: 'data.test.p = x' }))
  .map((row) => row.bindings?.x);
const code = (fn) => {
  try {
    fn();
  } catch (err) {
    return err.code;
  }
  return null;
};

test('undefined and false hold, defined and true do not', () => {
  assert.deepEqual(holds([p('\tnot false')]), [true]);
  assert.deepEqual(holds([p('\tnot true')]), []);
  assert.deepEqual(holds([p('\tnot input.missing')], '{}'), [true]);
  assert.deepEqual(holds([p('\tnot input.x')], '{"x":false}'), [true]);
  assert.deepEqual(holds([p('\tnot input.x')], '{"x":true}'), []);
  assert.deepEqual(holds([p('\tnot input.x')], '{"x":0}'), []);
  assert.deepEqual(holds([p('\tnot null')]), []);
});

test('negated unification, relations and calls', () => {
  assert.deepEqual(holds([p('\tnot 1 = 2')]), [true]);
  assert.deepEqual(holds([p('\tnot 1 = 1')]), []);
  assert.deepEqual(holds([p('\tnot 1 == 2')]), [true]);
  assert.deepEqual(holds([p('\tnot count([1, 2]) == 3')]), [true]);
  assert.deepEqual(holds([p('\tnot count([1, 2]) == 2')]), []);
  assert.deepEqual(holds([p('\tnot startswith("abc", "b")')]), [true]);
  assert.deepEqual(holds([p('\tnot f(1)', '\nf(x) := x + 1\n')]), []);
});

test('negated membership, with and without a key', () => {
  assert.deepEqual(holds([p('\tnot 3 in [1, 2]')]), [true]);
  assert.deepEqual(holds([p('\tnot 2 in [1, 2]')]), []);
  assert.deepEqual(holds([p('\tnot "b", 2 in {"a": 1}')]), [true]);
  assert.deepEqual(holds([p('\tnot "a", 1 in {"a": 1}')]), []);
});

test('a variable bound around the negation is read inside it', () => {
  const mod = (y) => `package test\n\np if {\n\ty := "${y}"\n\tnot data.test.q[y]\n}\n\nq contains x if {\n\tdata.b[x] = v\n}\n`;
  const run = (y) => JSON.parse(rego({
    modules: [mod(y)], data: '{"b":{"v0":1}}', query: 'data.test.p = x',
  })).map((row) => row.bindings?.x);
  assert.deepEqual(run('v1'), [true]);
  assert.deepEqual(run('v0'), []);
});

test('negation binds nothing outside itself', () => {
  const mod = 'package test\n\np := x if {\n\ty := 1\n\tnot input.a = y\n\tx := y\n}\n';
  assert.deepEqual(holds([mod], '{"a":2}'), [1]);
  assert.deepEqual(holds([mod], '{"a":1}'), []);
  const above = 'package test\n\np := x if {\n\tnot input.a = x\n\tx := 2\n}\n';
  assert.equal(code(() => holds([above], '{"a":1}')), 'rego_compile_error');
});

test('with modifiers apply to the negated literal', () => {
  assert.deepEqual(holds([p('\tnot input.x with input as {"x": false}')], '{"x":true}'), [true]);
  assert.deepEqual(holds([p('\tnot input.x with input as {"x": true}')], '{"x":false}'), []);
});

test('not some and not every are parse errors; not := is a compile error', () => {
  assert.equal(code(() => holds([p('\tnot some x in [1]')])), 'rego_parse_error');
  assert.equal(code(() => holds([p('\tnot every x in [1] { x > 0 }')])), 'rego_parse_error');
  assert.equal(code(() => holds([p('\tnot x := 1')])), 'rego_compile_error');
});
