// L022-some: `some x, y`: declared locals and their scope (DESIGN.md "Leaves" and "The parser"). Expected
// outcomes are OPA v1.23.0's; `some x in xs` is L024-some-in's and is only checked to still parse here.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const input = '{"a":[1,2],"foos":[2,1,0],"s":"x"}';
const run = (query, extra = {}) => rego({ query, input, ...extra });

function compileError(query, message, modules = []) {
  assert.throws(() => rego({ query, modules, input }), (err) => {
    assert.deepEqual([err.name, err.code, err.message], ['RegoError', 'rego_compile_error', message]);
    return true;
  });
}

test('a declared local is bound by the body and shown by its source name', () => {
  assert.equal(
    run('some x; x = 1'),
    '[{"bindings":{"x":1},"expressions":[{"text":"some x","value":true},{"text":"x = 1","value":true}]}]',
  );
  assert.equal(
    run('some x, y; x = 1; y = x'),
    '[{"bindings":{"x":1,"y":1},"expressions":[{"text":"some x, y","value":true},'
      + '{"text":"x = 1","value":true},{"text":"y = x","value":true}]}]',
  );
  assert.equal(
    run('some i; input.a[i] = 2; i'),
    '[{"bindings":{"i":1},"expressions":[{"text":"some i","value":true},'
      + '{"text":"input.a[i] = 2","value":true},{"text":"i","value":1}]}]',
  );
  assert.equal(run('some _; _ = 1'), '[{"expressions":[{"text":"some _","value":true},{"text":"_ = 1","value":true}]}]');
});

test('the declared local starts unbound, so it can be the index it is compared with', () => {
  const modules = ['package test\n\np := foo if {\n\tsome foo\n\tfoo == input.foos[foo]\n}\n'];
  assert.equal(
    rego({ modules, query: 'data.test.p = x', input: '{"foos":[2,1,0]}' }),
    '[{"bindings":{"x":1},"expressions":[{"text":"data.test.p = x","value":true}]}]',
  );
  assert.equal(rego({ modules, query: 'data.test.p = x', input: '{"foos":["foo"]}' }), '[]');
});

test('in a rule body: the head sees the local, and a rule of its name is shadowed', () => {
  const modules = ['package t\nx := "rule"\np := x if { some x; x = 1 }\nq := x if { true }\nf(a) := x if { some x; x = a }'];
  const value = (query) => JSON.parse(rego({ modules, query }))[0].expressions[0].value;
  assert.equal(value('data.t.p'), 1);
  assert.equal(value('data.t.q'), 'rule');
  assert.equal(value('data.t.f(7)'), 7);
});

test('a declared input or data shadows the root document from the declaration on', () => {
  assert.equal(
    run('some input; input = 1; input'),
    '[{"bindings":{"input":1},"expressions":[{"text":"some input","value":true},'
      + '{"text":"input = 1","value":true},{"text":"input","value":1}]}]',
  );
  assert.equal(
    run('y := input.s; some input; input = 2; y'),
    '[{"bindings":{"input":2,"y":"x"},"expressions":[{"text":"y := input.s","value":true},'
      + '{"text":"some input","value":true},{"text":"input = 2","value":true},{"text":"y","value":"x"}]}]',
  );
  const modules = ['package t\np := input if { some input; input = 7 }\nq := data if { some data; data = 8 }'];
  const value = (query) => JSON.parse(rego({ modules, query, input }))[0].expressions[0].value;
  assert.equal(value('data.t.p'), 7);
  assert.equal(value('data.t.q'), 8);
});

test('a name that already occurred in the body cannot be declared there', () => {
  compileError('x = 1; some x; x = 2', 'var x referenced above');
  compileError('x := 1; some x; x = 2', 'var x assigned above');
  compileError('some x; some x; x = 1', 'var x declared above');
  compileError('some x, x; x = 1', 'var x declared above');
  compileError('some x; x := 1', 'var x declared above');
  compileError('y := x; some x; x = 1', 'var x referenced above');
  compileError('data.t.f(1)', 'arg x redeclared', ['package t\nf(x) := y if { some x; x = 1; y = x }']);
  // The conflict stands even when the declared local is never used after it.
  compileError('x := 1; some x', 'var x assigned above');
  compileError('some x; some x', 'var x declared above');
  compileError('count(input.a); some count; count = 1', 'var count referenced above');
});

test('a declared local nothing uses is a compile error', () => {
  compileError('some x; true', 'declared var x unused');
  compileError('some x, y; x = 1', 'declared var y unused');
  compileError('1', 'declared var x unused', ['package t\np if { some x; true }']);
});

test('what cannot be declared', () => {
  for (const query of ['some 1; true', 'some x,; x = 1', 'some "x"; true']) {
    assert.throws(() => run(query), (err) => err.code === 'rego_parse_error', query);
  }
});

test('a bare mention before the ref that binds it still enumerates the ref', () => {
  assert.equal(
    run('some x; x < input.a[x]', { input: '{"a":[2,0,5]}' }),
    '[{"bindings":{"x":0},"expressions":[{"text":"some x","value":true},{"text":"x < input.a[x]","value":true}]},'
      + '{"bindings":{"x":2},"expressions":[{"text":"some x","value":true},{"text":"x < input.a[x]","value":true}]}]',
  );
  assert.equal(
    run('some x; y := [x, input.a[x]]; y', { input: '{"a":[10,20]}' }),
    '[{"bindings":{"x":0,"y":[0,10]},"expressions":[{"text":"some x","value":true},'
      + '{"text":"y := [x, input.a[x]]","value":true},{"text":"y","value":[0,10]}]},'
      + '{"bindings":{"x":1,"y":[1,20]},"expressions":[{"text":"some x","value":true},'
      + '{"text":"y := [x, input.a[x]]","value":true},{"text":"y","value":[1,20]}]}]',
  );
  // A recursion no shadowed root explains still stands.
  assert.throws(
    () => rego({ modules: ['package t\nq := data.t.q if { some data; data = 8 }'], query: 'data.t.q' }),
    (err) => err.code === 'rego_recursion_error',
  );
});

test('some … in still parses while its leaf is a stub', () => {
  assert.equal(
    run('some x in input.a; x'),
    '[{"bindings":{"x":1},"expressions":[{"text":"some x in input.a","value":true},{"text":"x","value":1}]},'
      + '{"bindings":{"x":2},"expressions":[{"text":"some x in input.a","value":true},{"text":"x","value":2}]}]',
  );
  assert.equal(
    run('some k, v in input.a; v = 2; k'),
    '[{"bindings":{"k":1,"v":2},"expressions":[{"text":"some k, v in input.a","value":true},'
      + '{"text":"v = 2","value":true},{"text":"k","value":1}]}]',
  );
});
