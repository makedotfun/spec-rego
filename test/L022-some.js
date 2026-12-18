// L022-some: `some x` declarations of locals and their scope (DESIGN.md "Leaves"). Expected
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

test('a declared var is bound by the body, not by the declaration', () => {
  assert.deepEqual(bindings('some x; x = 1'), ['{"x":1}']);
  assert.deepEqual(bindings('some x, y; x = 1; y = 2'), ['{"x":1,"y":2}']);
  assert.deepEqual(bindings('some x; [x, 2] = [1, 2]'), ['{"x":1}']);
  assert.deepEqual(bindings('some x; {"a": x} = {"a": 3}'), ['{"x":3}']);
  assert.deepEqual(bindings('some x; plus(1, 2, x)'), ['{"x":3}']);
  fails('some x; x == 1', 'rego_unsafe_var_error', 'var x is unsafe');
  assert.deepEqual(bindings('some x; x = [1, 2][_]'), ['{"x":1}', '{"x":2}']);
});

test('iteration through a ref index that reads the declared var', () => {
  assert.deepEqual(bindings('some foo; foo == input.foos[foo]', { input: '{"foos":[2,1,0]}' }), ['{"foo":1}']);
  assert.deepEqual(bindings('some foo; foo < input.foos[foo]', { input: '{"foos":[2,1,0]}' }), ['{"foo":0}']);
  assert.deepEqual(bindings('some foo; foo = input.foos[foo]', { input: '{"foos":[2,1,0]}' }), ['{"foo":1}']);
  assert.deepEqual(bindings('some k; k == input.o[k]', { input: '{"o":{"a":"a","b":"c"}}' }), ['{"k":"a"}']);
  assert.deepEqual(bindings('some x; x == [2, 1, 0][x] + 0'), ['{"x":1}']);
  assert.deepEqual(bindings('some x; x, [2, 1, 0][x] in [2, 1, 0]'), ['{"x":0}', '{"x":1}', '{"x":2}']);
  assert.deepEqual(bindings('some x; count([x, [2, 1, 0][x]]) == 2; x == 1'), ['{"x":1}']);
  const modules = ['package test\np := foo if {\n\tsome foo\n\tfoo == input.foos[foo]\n}\n'];
  assert.deepEqual(bindings('data.test.p = x', { modules, input: '{"foos":[2,1,0]}' }), ['{"x":1}']);
  const data = ['package test\nfoos := [2, 1, 0]\np := foo if {\n\tsome foo\n\tfoo == data.test.foos[foo]\n}\n'];
  assert.deepEqual(bindings('data.test.p = x', { modules: data }), ['{"x":1}']);
});

test('safety reordering binds the declared var where the body allows', () => {
  assert.deepEqual(bindings('some x; x == 1; x = [2, 1, 0][x]'), ['{"x":1}']);
  assert.deepEqual(bindings('some x; not x == 1; x = 2'), ['{"x":2}']);
  assert.deepEqual(bindings('some x; x == input.a[x]; x == input.b[x]', { input: '{"a":[1,1],"b":[0,1]}' }), ['{"x":1}']);
  const modules = ['package test\nf(a, b) := a + b\np := f(x, input.foos[x]) if {\n\tsome x\n}\n'];
  assert.deepEqual(bindings('data.test.p = x', { modules, input: '{"foos":[2,1,0]}' }), ['{"x":2}']);
});

test('a declaration shadows in nested bodies and nowhere else', () => {
  assert.deepEqual(bindings('x := 1; y := [z | some x; x = 2; z := x]; y = w'), ['{"w":[2],"x":1,"y":[2]}']);
  assert.deepEqual(bindings('x := 1; every x in [2] { x == 2 }; x == 1'), ['{"x":1}']);
  const modules = ['package test\nimport future.keywords.not\np := x if {\n\tx := 5\n\tnot { some x; x = 6; x == 5 }\n}\n'];
  assert.deepEqual(bindings('data.test.p = x', { modules }), ['{"x":5}']);
  const head = ['package test\np[x] := x if {\n\tsome x\n\tx = [10, 20][x]\n}\n'];
  assert.deepEqual(bindings('data.test.p = x', { modules: head }), ['{"x":{}}']);
  const key = ['package test\np[k] := v if {\n\tsome k\n\tv := {"a": 1}[k]\n}\n'];
  assert.deepEqual(bindings('data.test.p = x', { modules: key }), ['{"x":{"a":1}}']);
});

test('redeclaration, unused and referenced-above declarations', () => {
  fails('some x; some x; x = 1', 'rego_compile_error', 'var x declared above');
  fails('some x, x; x = 1', 'rego_compile_error', 'var x declared above');
  fails('some x; true', 'rego_compile_error', 'declared var x unused');
  fails('some x; x := 1', 'rego_compile_error', 'var x declared above');
  fails('x = 1; some x', 'rego_compile_error', 'var x referenced above');
  fails('every x in [1] { some x; x = 2 }', 'rego_compile_error', 'var x declared above');
  fails('some [x]', 'rego_parse_error');
  fails('some x, y, z in [1]', 'rego_parse_error');
});

test('declaring a root document shadows it from the declaration on', () => {
  assert.deepEqual(bindings('some input; input = {"a": 1}; input.a = x'), ['{"input":{"a":1},"x":1}']);
  assert.deepEqual(bindings('some data; data = 1; data = x'), ['{"data":1,"x":1}']);
  assert.deepEqual(bindings('some input; [10, 20][input] == 20'), ['{"input":1}']);
  const modules = ['package test\np := x if {\n\tsome input\n\tinput = {"a": 1}\n\tx := input.a\n}\n'];
  assert.deepEqual(bindings('data.test.p = x', { modules, input: '{"a":9}' }), ['{"x":1}']);
  const shadowed = ['package test\np if {\n\tsome input\n\tinput = {}\n\tnot input.a\n}\n'];
  assert.deepEqual(bindings('data.test.p = x', { modules: shadowed, input: '{"a":true}' }), ['{"x":true}']);
  fails('some input; input.a == 1', 'rego_unsafe_var_error', 'var input is unsafe');
  fails('some input; input == 1', 'rego_unsafe_var_error', 'var input is unsafe');
  fails('some input; input = input.a', 'rego_unsafe_var_error', 'var input is unsafe');
  fails('some input; input[input] == 1', 'rego_unsafe_var_error', 'var input is unsafe');
});

test('the declaration is an expression of its own in the result', () => {
  assert.equal(rego({ query: 'some x; x = 1' }),
    '[{"bindings":{"x":1},"expressions":[{"text":"some x","value":true},{"text":"x = 1","value":true}]}]');
});
