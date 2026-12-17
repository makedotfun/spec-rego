// L022-some: `some x, y`: declared locals and their scope (DESIGN.md "Leaves").
// Expected outcomes are OPA v1.23.0's. Redeclaration and unused-declaration errors are
// the locals/declarations stages' (L012-assign, L032-declarations); they are asserted
// here only as the scope rules a `some` declaration lives under.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bindings = (query, extra = {}) => JSON.parse(rego({ query, ...extra }))
  .map((row) => JSON.stringify(row.bindings ?? {}));

function fails(query, code, message, extra = {}) {
  assert.throws(() => rego({ query, ...extra }), (err) => {
    assert.equal(err.code, code);
    assert.equal(err.message, message);
    return true;
  });
}

test('a declaration binds nothing; the body binds the variable', () => {
  assert.deepEqual(bindings('some x; x = 1'), ['{"x":1}']);
  assert.deepEqual(bindings('some x, y, z; x = 1; y = 2; z = 3'), ['{"x":1,"y":2,"z":3}']);
  assert.deepEqual(bindings('some x; x = [1, 2][_]'), ['{"x":1}', '{"x":2}']);
  assert.deepEqual(bindings('some x; x = 1; not x = 2'), ['{"x":1}']);
  assert.deepEqual(bindings('x = 1; some y; y = x'), ['{"x":1,"y":1}']);
});

test('in a rule, the head reads the declared local', () => {
  const modules = ['package test\n\np := foo if {\n\tsome foo\n\tfoo == input.foos[foo]\n}\n'];
  assert.deepEqual(bindings('data.test.p = x', { modules, input: '{"foos":[2,1,0]}' }), ['{"x":1}']);
  assert.deepEqual(bindings('data.test.p = x', { modules, input: '{"foos":["foo"]}' }), []);
});

test('a comparison reads the variable its right ref binds', () => {
  assert.deepEqual(bindings('some x; x == [2, 1, 0][x]'), ['{"x":1}']);
  assert.deepEqual(bindings('some x; x != [2, 1, 0][x]'), ['{"x":0}', '{"x":2}']);
  assert.deepEqual(bindings('xs := [2, 1, 0]; some x; x == xs[x]'), ['{"x":1,"xs":[2,1,0]}']);
});

test('the declared name shadows an outer one in a nested body', () => {
  assert.deepEqual(bindings('x := 1; ys := [x | some x; x = 2]; ys; x'), ['{"x":1,"ys":[2]}']);
  assert.deepEqual(bindings('some x; x = 1; ys := [x | some x; x = 2]; ys; x'),
    ['{"x":1,"ys":[2]}']);
  assert.deepEqual(bindings('x := 1; every y in [1] { some x; x = 2; y = 1 }; x'), ['{"x":1}']);
  const modules = ['package t\nx := 1\np := y if { some x; x = 2; y := x }'];
  assert.deepEqual(bindings('data.t.p = x', { modules }), ['{"x":2}']);
});

test('`in` after the first or second term is `some … in`, patterns included', () => {
  assert.deepEqual(bindings('some x in [1, 2]'), ['{"x":1}', '{"x":2}']);
  assert.deepEqual(bindings('some k, v in {"a": 1}'), ['{"k":"a","v":1}']);
  assert.deepEqual(bindings('some {"foo": x} in [{"foo": 100}, {"what": "ever"}]'), ['{"x":100}']);
  assert.deepEqual(bindings('some "foo", x in {"foo": 100}'), ['{"x":100}']);
  assert.deepEqual(bindings('some [a, b] in [[1, 2]]'), ['{"a":1,"b":2}']);
});

test('`some input` and `some data` declare locals of those names', () => {
  assert.deepEqual(bindings('some input; input = 1', { input: '2' }), ['{"input":1}']);
  assert.deepEqual(bindings('input = 2; some input; input = 1', { input: '2' }), ['{"input":1}']);
  assert.deepEqual(bindings('some data; data = 1'), ['{"data":1}']);
  const modules = ['package t\np := input if { some input; input = 1 }'];
  assert.deepEqual(bindings('data.t.p = x', { modules, input: '2' }), ['{"x":1}']);
});

test('one scope declares a name once', () => {
  fails('some x; some x; x = 1', 'rego_compile_error', 'var x declared above');
  fails('some x, x; x = 1', 'rego_compile_error', 'var x declared above');
  fails('some x; x := 1', 'rego_compile_error', 'var x declared above');
  fails('x := 1; some x', 'rego_compile_error', 'var x assigned above');
  fails('x = 1; some x', 'rego_compile_error', 'var x referenced above');
  fails('some x', 'rego_compile_error', 'declared var x unused');
  const modules = ['package t\nf(x) := y if { some x; y = x }'];
  fails('data.t.f(3) = y', 'rego_compile_error', 'arg x redeclared', { modules });
});

test('a plain `some` list holds variables only', () => {
  for (const query of ['some 1', 'some x, [y]; x = 1', 'some x.y; x = 1', 'some (x); x = 1',
    'some x == y', 'some x, y, z in [1]', 'some in [1]']) {
    assert.throws(() => rego({ query }), (err) => err.code === 'rego_parse_error', query);
  }
});
