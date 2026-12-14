// L022-some: `some x, y`, declared locals and their scope (DESIGN.md "Leaves").
// Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const rows = (query, extra = {}) => JSON.parse(rego({ query, ...extra }));
const bindings = (query, extra = {}) => rows(query, extra)
  .map((row) => JSON.stringify(row.bindings ?? {}));

function errorOf(query, extra = {}) {
  try {
    rego({ query, ...extra });
  } catch (err) {
    return `${err.code}: ${err.message}`;
  }
  return 'no error';
}

test('a declaration binds nothing and is no query expression', () => {
  assert.deepEqual(rows('some x; x = 3'),
    [{ bindings: { x: 3 }, expressions: [{ text: 'x = 3', value: true }] }]);
  assert.deepEqual(bindings('some x, y, z; x = 1; y = x + 1; z = y + 1'), ['{"x":1,"y":2,"z":3}']);
  assert.deepEqual(bindings('some x; x = input[_]', { input: '[3,4]' }), ['{"x":3}', '{"x":4}']);
  assert.deepEqual(bindings('x := 1; some y; y = x'), ['{"x":1,"y":1}']);
});

test('a declared local is bound by the ref that iterates over it', () => {
  assert.deepEqual(bindings('some x; x == input[x]', { input: '[0,1]' }), ['{"x":0}', '{"x":1}']);
  assert.deepEqual(bindings('some x; x == input[x]', { input: '[2,1,0]' }), ['{"x":1}']);
  assert.deepEqual(bindings('some x; x < input[x]', { input: '[5,0,2]' }), ['{"x":0}']);
  assert.deepEqual(bindings('some k; k == input[k]', { input: '{"a":"a","b":"c"}' }), ['{"k":"a"}']);
  assert.deepEqual(bindings('some x; x == count(input[x])', { input: '["a","b"]' }), ['{"x":1}']);
  const modules = ['package test\n\np := foo if {\n\tsome foo\n\tfoo == input.foos[foo]\n}\n'];
  assert.deepEqual(bindings('data.test.p = x', { modules, input: '{"foos":[2,1,0]}' }), ['{"x":1}']);
  assert.deepEqual(bindings('data.test.p = x', { modules, input: '{"foos":["foo"]}' }), []);
});

test('in rules, functions and heads', () => {
  assert.deepEqual(bindings('data.test.p = x',
    { modules: ['package test\np contains x if { some x; x == input[x] }\n'], input: '[0,1,5]' }),
  ['{"x":[0,1]}']);
  assert.deepEqual(bindings('data.test.p = x',
    { modules: ['package test\np[k] := v if { some k, v; input[k] = v }\n'], input: '{"a":1}' }),
  ['{"x":{"a":1}}']);
  assert.deepEqual(bindings('data.test.f(1) = x',
    { modules: ['package test\nf(a) := x if { some x; x = a + 1 }\n'] }), ['{"x":2}']);
  assert.deepEqual(bindings('data.test.p = x',
    { modules: ['package test\nq := 5\np := q if { some q; q = 2 }\n'] }), ['{"x":2}']);
});

test('shadowing in nested bodies', () => {
  assert.deepEqual(bindings('x := 1; y = [x | some x; x = 2]; z = x'), ['{"x":1,"y":[2],"z":1}']);
  assert.deepEqual(bindings('x := 1; y = [x | some x; x == input[x]]', { input: '[0,1]' }),
    ['{"x":1,"y":[0,1]}']);
  assert.deepEqual(bindings('some x; x = 1; y = [x | some x; x = 2]'), ['{"x":1,"y":[2]}']);
});

test('declaration errors', () => {
  assert.equal(errorOf('some x; x := 3'), 'rego_compile_error: var x declared above');
  assert.equal(errorOf('x := 1; some x; x = 2'), 'rego_compile_error: var x assigned above');
  assert.equal(errorOf('x = 1; some x'), 'rego_compile_error: var x referenced above');
  assert.equal(errorOf('some x; some x; x = 1'), 'rego_compile_error: var x declared above');
  assert.equal(errorOf('some x'), 'rego_compile_error: declared var x unused');
  assert.equal(errorOf('some _, _; true'), 'rego_compile_error: declared var _ unused');
  assert.equal(errorOf('some x with input as 2; x = input').startsWith('rego_parse_error'), true);
  assert.equal(errorOf('data.test.f(1) = x',
    { modules: ['package test\nf(x) := y if { some x; x = 2; y = x }\n'] }),
  'rego_compile_error: arg x redeclared');
});

test('some input and some data shadow the root documents', () => {
  assert.deepEqual(bindings('some input; input = 1; x = input'), ['{"input":1,"x":1}']);
  assert.deepEqual(bindings('some data; data = 1; x = data'), ['{"data":1,"x":1}']);
  assert.deepEqual(bindings('x = input; some input; input = 1', { input: '9' }), ['{"input":1,"x":9}']);
  assert.deepEqual(bindings('data.test.p = x',
    { modules: ['package test\np := data if { some data; data = 3 }\n'] }), ['{"x":3}']);
  assert.equal(errorOf('some input; input.foo = 1'), 'rego_unsafe_var_error: var input is unsafe');
});

test('some … in patterns are handed to their leaf', () => {
  assert.deepEqual(bindings('some {"a": x} in [{"a":1}]'), ['{"x":1}']);
  assert.deepEqual(bindings('some x, [y] in [[1]]'), ['{"x":0,"y":1}']);
  assert.deepEqual(bindings('some [x, y] in [[1,2]]'), ['{"x":1,"y":2}']);
});
