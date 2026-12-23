// L022-some: `some x, y`: declared locals and their scope (DESIGN.md "Leaves").
// Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bindings = (query, extra = {}) => JSON.parse(rego({ query, ...extra }))
  .map((row) => JSON.stringify(row.bindings ?? {}));
const fails = (query, code, message, extra = {}) => {
  assert.throws(() => rego({ query, ...extra }), (err) => {
    assert.equal(err.code, code, query);
    if (message !== null) assert.equal(err.message, message, query);
    return true;
  });
};
const compileError = (query, message, extra) => fails(query, 'rego_compile_error', message, extra);
const parseError = (query) => fails(query, 'rego_parse_error', null);

test('declared locals bind by unification and iteration', () => {
  assert.deepEqual(bindings('some x; x = 1'), ['{"x":1}']);
  assert.deepEqual(bindings('some x, y; x = 1; y = 2'), ['{"x":1,"y":2}']);
  assert.deepEqual(bindings('some x; x = [10, 20][_]'), ['{"x":10}', '{"x":20}']);
  assert.deepEqual(bindings('some i; input.servers[i] == "web"', { input: '{"servers":["db","web"]}' }),
    ['{"i":1}']);
});

test('the fixpoint: a declared variable its own ref binds', () => {
  const input = '{"foos":[2,1,0]}';
  assert.deepEqual(bindings('some foo; foo == input.foos[foo]', { input }), ['{"foo":1}']);
  assert.deepEqual(bindings('some foo; foo < input.foos[foo]', { input }), ['{"foo":0}']);
  assert.deepEqual(bindings('some foo; [foo, input.foos[foo]] == [1, 1]', { input }), ['{"foo":1}']);
  const modules = ['package test\n\np := foo if {\n\tsome foo\n\tfoo == input.foos[foo]\n}\n'];
  assert.deepEqual(bindings('data.test.p = x', { modules, input }), ['{"x":1}']);
  const negative = ['package test\n\np if {\n\tsome foo\n\tfoo == input.foos[foo]\n}\n'];
  assert.deepEqual(bindings('data.test.p = x', { modules: negative, input: '{"foos":["foo"]}' }), []);
});

test('scope: nested bodies shadow, the head sees the declaration', () => {
  assert.deepEqual(bindings('x := 1; xs := [x | some x; x = 2]'), ['{"x":1,"xs":[2]}']);
  assert.deepEqual(bindings('xs := [x | some x; x = 1]; x = 2'), ['{"x":2,"xs":[1]}']);
  const modules = ['package example\n\np contains x if { some x; x = 1 }\n'];
  assert.deepEqual(bindings('data.example.p = x', { modules }), ['{"x":[1]}']);
  const head = ['package example\n\np[x] := 1 if { some x; x = "a" }\n'];
  assert.deepEqual(bindings('data.example.p = x', { modules: head }), ['{"x":{"a":1}}']);
});

test('a wildcard declares nothing', () => {
  assert.deepEqual(bindings('some _; true'), ['{}']);
  assert.deepEqual(bindings('some _, _; true'), ['{}']);
  assert.deepEqual(bindings('some _, x; x = 1'), ['{"x":1}']);
});

test('declaration errors are OPA\'s', () => {
  compileError('some x; true', 'declared var x unused');
  compileError('some x, y; x = 1', 'declared var y unused');
  compileError('some x, x; x = 1', 'var x declared above');
  compileError('some x; some x; x = 1', 'var x declared above');
  compileError('y = x; some x; x = 1', 'var x referenced above');
  compileError('x := 1; some x; x = 1', 'var x assigned above');
  compileError('some x; x := 1', 'var x declared above');
  const arg = ['package test\n\nf(x) := 1 if { some x; x = 1 }\n'];
  compileError('data.test.f(1) = y', 'arg x redeclared', { modules: arg });
});

test('only identifiers declare; a call is no declaration', () => {
  parseError('some 1');
  parseError('some "x"');
  parseError('some [x]; x = 1');
  parseError('some (x); x = 1');
  parseError('some f(x)');
  parseError('some x == 1');
  parseError('some x,');
  parseError('some x, y, z in [1]');
});

test('some … in is handed over, patterns and all', () => {
  assert.deepEqual(bindings('some x in [1, 2]'), ['{"x":1}', '{"x":2}']);
  assert.deepEqual(bindings('some {"foo": x} in [{"foo": 1}]'), ['{"x":1}']);
  assert.deepEqual(bindings('some "foo", x in {"foo": 1}'), ['{"x":1}']);
  assert.deepEqual(bindings('some (x in [1, 2])'), ['{"x":1}', '{"x":2}']);
});

test('input and data: declared in a query, shadowed in a module', () => {
  assert.deepEqual(bindings('some input; input = 1'), ['{"input":1}']);
  assert.deepEqual(bindings('some data; data = 1'), ['{"data":1}']);
  fails('some input; input == 1', 'rego_unsafe_var_error', 'var input is unsafe');
  const modules = ['package test\n\np if { some input; input = 1 }\n'];
  compileError('data.test.p = x',
    'variables must not shadow input (use a different variable name)', { modules });
  const data = ['package test\n\np if { some data; data = 1 }\n'];
  compileError('data.test.p = x',
    'variables must not shadow data (use a different variable name)', { modules: data });
});
