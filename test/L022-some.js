// L022-some: `some x, y`: declared locals and their scope (DESIGN.md "Leaves"). Expected outcomes are
// OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const input = '{"a":[2,1,0],"b":[10,20,30]}';
const run = (query, extra = {}) => rego({ query, input, ...extra });

function compileError(query, message, modules = []) {
  assert.throws(() => rego({ query, modules, input }), (err) => {
    assert.deepEqual([err.name, err.code, err.message], ['RegoError', 'rego_compile_error', message]);
    return true;
  });
}

test('a declared local is bound by a later literal and shown by its source name', () => {
  assert.equal(run('some x; x = 1'), '[{"bindings":{"x":1},"expressions":[{"text":"x = 1","value":true}]}]');
  assert.equal(
    run('some x, y; x = input.b[y]'),
    '[{"bindings":{"x":10,"y":0},"expressions":[{"text":"x = input.b[y]","value":true}]},'
      + '{"bindings":{"x":20,"y":1},"expressions":[{"text":"x = input.b[y]","value":true}]},'
      + '{"bindings":{"x":30,"y":2},"expressions":[{"text":"x = input.b[y]","value":true}]}]',
  );
});

test('a ref iterates a declared local, in a comparison too', () => {
  assert.equal(
    run('some x; input.b[x]'),
    '[{"bindings":{"x":0},"expressions":[{"text":"input.b[x]","value":10}]},'
      + '{"bindings":{"x":1},"expressions":[{"text":"input.b[x]","value":20}]},'
      + '{"bindings":{"x":2},"expressions":[{"text":"input.b[x]","value":30}]}]',
  );
  assert.equal(run('some x; x == input.a[x]'), '[{"bindings":{"x":1},"expressions":[{"text":"x == input.a[x]","value":true}]}]');
  assert.equal(run('some x; x < input.a[x]'), '[{"bindings":{"x":0},"expressions":[{"text":"x < input.a[x]","value":true}]}]');
});

test('the declaration shadows a rule of the name, and the head sees it', () => {
  const modules = ['package test\nq := 9\np := x if { some q; q = 2; x := q }'];
  assert.equal(run('data.test.p = x', { modules }), '[{"bindings":{"x":2},"expressions":[{"text":"data.test.p = x","value":true}]}]');
  const head = ['package test\np[x] := input.b[x] if { some x }'];
  assert.equal(
    run('data.test.p = x', { modules: head }),
    '[{"bindings":{"x":{"0":10,"1":20,"2":30}},"expressions":[{"text":"data.test.p = x","value":true}]}]',
  );
});

test('a root document may be declared, in a query and in a rule', () => {
  assert.equal(run('some input; input = 1'), '[{"bindings":{"input":1},"expressions":[{"text":"input = 1","value":true}]}]');
  const modules = ['package test\np := input.x if { some input; input = {"x": 5} }'];
  assert.equal(run('data.test.p = x', { modules }), '[{"bindings":{"x":5},"expressions":[{"text":"data.test.p = x","value":true}]}]');
  assert.throws(() => run('some input; input.x = 1'), (err) => err.code === 'rego_unsafe_var_error' && err.message === 'var input is unsafe');
});

test('a name referenced, assigned or declared above is refused, as is an unused declaration', () => {
  compileError('x = 1; some x; x = 2', 'var x referenced above');
  compileError('x := 1; some x; x = 2', 'var x assigned above');
  compileError('some x; some x; x = 1', 'var x declared above');
  compileError('some x; x := 1', 'var x declared above');
  compileError('some x', 'declared var x unused');
  compileError('some _; true', 'declared var _ unused');
  compileError('data.test.f(1) = x', 'arg x redeclared', ['package test\nf(x) := 1 if { some x; x = 2 }']);
});

test('some … in patterns are terms, and a pattern may name a variable twice', () => {
  assert.equal(run('some "a" in ["a"]'), '[{"expressions":[{"text":"some \\"a\\" in [\\"a\\"]","value":true}]}]');
  assert.equal(
    run('some {"a": x} in [{"a": 1}]'),
    '[{"bindings":{"x":1},"expressions":[{"text":"some {\\"a\\": x} in [{\\"a\\": 1}]","value":true}]}]',
  );
  assert.equal(run('some x, x in [10, 20]'), '[]');
  assert.equal(
    run('some [x, x] in [[1, 1], [1, 2]]'),
    '[{"bindings":{"x":1},"expressions":[{"text":"some [x, x] in [[1, 1], [1, 2]]","value":true}]}]',
  );
});

test('some … in still iterates', () => {
  assert.equal(
    run('some x in [1, 2]'),
    '[{"bindings":{"x":1},"expressions":[{"text":"some x in [1, 2]","value":true}]},'
      + '{"bindings":{"x":2},"expressions":[{"text":"some x in [1, 2]","value":true}]}]',
  );
});
