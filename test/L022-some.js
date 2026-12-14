// L022-some: `some x, y` declared locals and their scope. Expected outcomes
// are OPA v1.23.0's (`opa eval`), checked case by case against the binary.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, extra = {}) => rego({ query, ...extra });

function error(query, code, message, extra = {}) {
  assert.throws(() => run(query, extra), (err) => {
    assert.deepEqual([err.name, err.code, err.message], ['RegoError', code, message]);
    return true;
  });
}

test('a declaration binds nothing and is no expression of the answer', () => {
  assert.equal(run('some x; x = 1'),
    '[{"bindings":{"x":1},"expressions":[{"text":"x = 1","value":true}]}]');
  assert.equal(run('some x, y; x = 1; y = 2'),
    '[{"bindings":{"x":1,"y":2},"expressions":[{"text":"x = 1","value":true},'
    + '{"text":"y = 2","value":true}]}]');
  assert.equal(run('some x; x = [10,20][_]; x > 10'),
    '[{"bindings":{"x":20},"expressions":[{"text":"x = [10,20][_]","value":true},'
    + '{"text":"x > 10","value":true}]}]');
});

test('a declared variable is bound by the ref that names it', () => {
  const input = '{"foos":[2,1,0]}';
  assert.equal(run('some foo; foo == input.foos[foo]', { input }),
    '[{"bindings":{"foo":1},"expressions":[{"text":"foo == input.foos[foo]","value":true}]}]');
  assert.equal(run('some foo; foo < input.foos[foo]', { input }),
    '[{"bindings":{"foo":0},"expressions":[{"text":"foo < input.foos[foo]","value":true}]}]');
  const modules = ['package test\np := foo if { some foo; foo == input.foos[foo] }'];
  assert.equal(run('data.test.p = x', { modules, input }),
    '[{"bindings":{"x":1},"expressions":[{"text":"data.test.p = x","value":true}]}]');
  assert.equal(run('some x; y := x + input.foos[x]', { input }),
    '[{"bindings":{"x":0,"y":2},"expressions":[{"text":"y := x + input.foos[x]","value":true}]},'
    + '{"bindings":{"x":1,"y":2},"expressions":[{"text":"y := x + input.foos[x]","value":true}]},'
    + '{"bindings":{"x":2,"y":2},"expressions":[{"text":"y := x + input.foos[x]","value":true}]}]');
});

test('a declaration shadows a rule, an import and a root document', () => {
  const modules = ['package t\nq := 5\np := x if { some q; q = 1; x = q }'];
  assert.equal(run('data.t.p = y', { modules }),
    '[{"bindings":{"y":1},"expressions":[{"text":"data.t.p = y","value":true}]}]');
  assert.equal(run('some input; input = {"a":1}; input.a == 1', { input: '{"a":2}' }),
    '[{"bindings":{"input":{"a":1}},"expressions":[{"text":"input = {\\"a\\":1}","value":true},'
    + '{"text":"input.a == 1","value":true}]}]');
  assert.equal(run('some data; data = 1'),
    '[{"bindings":{"data":1},"expressions":[{"text":"data = 1","value":true}]}]');
  assert.equal(run('y := [input | some input; input = 2]', { input: '{"a":1}' }),
    '[{"bindings":{"y":[2]},"expressions":[{"text":"y := [input | some input; input = 2]","value":true}]}]');
});

test('a nested body declares its own, and captures the outer otherwise', () => {
  assert.equal(run('x := 1; y := [x | some x; x = 2]; x == 1'),
    '[{"bindings":{"x":1,"y":[2]},"expressions":[{"text":"x := 1","value":true},'
    + '{"text":"y := [x | some x; x = 2]","value":true},{"text":"x == 1","value":true}]}]');
  assert.equal(run('x := 9; every v in [1,2] { some x; x = v }; x == 9'),
    '[{"bindings":{"x":9},"expressions":[{"text":"x := 9","value":true},'
    + '{"text":"every v in [1,2] { some x; x = v }","value":true},{"text":"x == 9","value":true}]}]');
  const modules = ['package t\nimport rego.v2\np := y if { x := 9; { some x; x = 1 } and true; y = x }'];
  assert.equal(run('data.t.p = y', { modules }),
    '[{"bindings":{"y":9},"expressions":[{"text":"data.t.p = y","value":true}]}]');
});

test('the declaration errors are OPA\'s', () => {
  error('some x; true', 'rego_compile_error', 'declared var x unused');
  error('some x, y; x = 1', 'rego_compile_error', 'declared var y unused');
  error('some _; _ = 1', 'rego_compile_error', 'declared var _ unused');
  error('some x; some x; x = 1', 'rego_compile_error', 'var x declared above');
  error('some x, x; x = 1', 'rego_compile_error', 'var x declared above');
  error('some x; x := 1', 'rego_compile_error', 'var x declared above');
  error('x := 1; some x; x = 1', 'rego_compile_error', 'var x assigned above');
  error('x = 1; some x; x = 1', 'rego_compile_error', 'var x referenced above');
  error('some input; true with input as 1', 'rego_compile_error', 'declared var input unused');
  error('some count; count = 1; y := count([1])', 'rego_compile_error', 'called function count shadowed');
  const modules = ['package t\nf(x) := x if { some x; x = 1 }\np := f(2)'];
  error('data.t.p = y', 'rego_compile_error', 'arg x redeclared', { modules });
});

test('a declared variable nothing binds is unsafe', () => {
  const modules = ['package t\np if { some x; x == 1 }'];
  error('data.t.p', 'rego_unsafe_var_error', 'var x is unsafe', { modules });
  error('y := [x | some x; x == 1]', 'rego_unsafe_var_error', 'var x is unsafe');
});

test('only variables are declared, and no `with` follows', () => {
  error('some 1', 'rego_parse_error', 'expected var');
  error('some [x]; x = 1', 'rego_parse_error', 'expected var');
  error('some x.y; x = 1', 'rego_parse_error', 'expected var');
  error('some x with input as 1; x = 1', 'rego_parse_error', 'unexpected with keyword');
  error('some x, y, z in [1]; true', 'rego_parse_error', 'unexpected in keyword');
});

test('`in` after the terms is the some-in literal, patterns and all', () => {
  assert.equal(run('some [a, b] in [[1,2],[3,4]]'),
    '[{"bindings":{"a":1,"b":2},"expressions":[{"text":"some [a, b] in [[1,2],[3,4]]","value":true}]},'
    + '{"bindings":{"a":3,"b":4},"expressions":[{"text":"some [a, b] in [[1,2],[3,4]]","value":true}]}]');
  assert.equal(run('some "k", v in {"k": 9}'),
    '[{"bindings":{"v":9},"expressions":[{"text":"some \\"k\\", v in {\\"k\\": 9}","value":true}]}]');
});
