// L022-some: `some x, y`, declared locals and their scope (DESIGN.md "Leaves"). Expected
// outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bindings = (query, extra = {}) => JSON.parse(rego({ query, ...extra }))
  .map((row) => JSON.stringify(row.bindings ?? {}));
const fails = (query, code, message, extra = {}) => assert.throws(
  () => rego({ query, ...extra }),
  (err) => err.name === 'RegoError' && err.code === code && (message === undefined || err.message === message),
);

test('a declaration binds nothing; the body binds its variables', () => {
  assert.deepEqual(bindings('some x; x = 1'), ['{"x":1}']);
  assert.deepEqual(bindings('some x, y, z; x = 1; y = 2; z = 3'), ['{"x":1,"y":2,"z":3}']);
  assert.deepEqual(bindings('some x; x = [1, 2][_]; x == 2'), ['{"x":2}']);
  assert.deepEqual(bindings('some x, y; [x, y] = [1, 2]'), ['{"x":1,"y":2}']);
  assert.deepEqual(bindings('some x; x = input[_]; x > 1', { input: '[1, 2, 3]' }),
    ['{"x":2}', '{"x":3}']);
});

test('the fixpoint: a ref among a call\'s arguments binds for the whole call', () => {
  const modules = ['package test\n\np := foo if {\n\tsome foo\n\tfoo == input.foos[foo]\n}\n'];
  assert.deepEqual(bindings('data.test.p = x', { modules, input: '{"foos":[2,1,0]}' }), ['{"x":1}']);
  assert.deepEqual(bindings('data.test.p = x', { modules, input: '{"foos":["foo"]}' }), []);
  assert.deepEqual(bindings('some x; x == [2, 1, 0][x]'), ['{"x":1}']);
  assert.deepEqual(bindings('some x; y := x + [10, 20][x]'), ['{"x":0,"y":10}', '{"x":1,"y":21}']);
});

test('scope: shadowing, nested bodies, a rule head', () => {
  assert.deepEqual(bindings('x = 1; y = [z | some x; x = 2; z = x]; x == 1'), ['{"x":1,"y":[2]}']);
  assert.deepEqual(bindings('every v in [1, 2] { some x; x = v; x > 0 }'), ['{}']);
  const modules = ['package test\np := 1\nq := p if { some p; p = 2 }\n'];
  assert.deepEqual(bindings('data.test.q = x', { modules }), ['{"x":2}']);
  assert.deepEqual(bindings('some count; count = 1; x = count'), ['{"count":1,"x":1}']);
});

test('a declared root document shadows the document from there on', () => {
  assert.deepEqual(bindings('some input; input = 1; x = input', { input: '2' }),
    ['{"input":1,"x":1}']);
  assert.deepEqual(bindings('x = input; some input; input = 1', { input: '2' }),
    ['{"input":1,"x":2}']);
  assert.deepEqual(bindings('some data; data = 1; x = data'), ['{"data":1,"x":1}']);
  assert.deepEqual(bindings('some input; x = input; input = 1'), ['{"input":1,"x":1}']);
  assert.deepEqual(bindings('some input; input = [10, 20]; x = input[1]'),
    ['{"input":[10,20],"x":20}']);
  assert.deepEqual(bindings('[x | some input; input = 1; x = input] = y'), ['{"y":[1]}']);
  const modules = ['package test\np := input if { some input; input = 1 }\n'];
  assert.deepEqual(bindings('data.test.p = x', { modules }), ['{"x":1}']);
  fails('some input; x = input', 'rego_unsafe_var_error', 'var input is unsafe');
});

test('declaration errors', () => {
  fails('some x; some x; x = 1', 'rego_compile_error', 'var x declared above');
  fails('some x, x; x = 1', 'rego_compile_error', 'var x declared above');
  fails('some input; some input; x = input', 'rego_compile_error', 'var input declared above');
  fails('x = 1; some x; x = 2', 'rego_compile_error', 'var x referenced above');
  fails('x := 1; some x; x = 1', 'rego_compile_error', 'var x assigned above');
  fails('some x; x := 1', 'rego_compile_error', 'var x declared above');
  fails('some x', 'rego_compile_error', 'declared var x unused');
  fails('some input; true', 'rego_compile_error', 'declared var input unused');
  fails('some count; x = count([1])', 'rego_compile_error', 'called function count shadowed');
});

test('only variables are declared; `in` hands over to some-in', () => {
  for (const query of ['some 1', 'some x.y', 'some f(x)', 'some [x]', 'some x,', 'some x, y, z in [1]']) {
    fails(query, 'rego_parse_error');
  }
  assert.deepEqual(bindings('some [a, b] in [[1, 2], [3]]'), ['{"a":1,"b":2}']);
  assert.deepEqual(bindings('some "a", v in {"a": 1}'), ['{"v":1}']);
  assert.deepEqual(bindings('some input in [1, 2]; x = input'),
    ['{"input":1,"x":1}', '{"input":2,"x":2}']);
  assert.deepEqual(bindings('some [input] in [[1], [2]]; x = input'),
    ['{"input":1,"x":1}', '{"input":2,"x":2}']);
});
