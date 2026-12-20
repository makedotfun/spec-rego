// L021-not: Negation: `not expr`, undefined as true (DESIGN.md "Leaves"). Expected outcomes are
// OPA v1.23.0's: the literal holds once, binding nothing, exactly when the expression has no
// solution under the bindings around it.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bindings = (query, extra = {}) => JSON.parse(rego({ query, ...extra }))
  .map((row) => JSON.stringify(row.bindings ?? {}));

const rule = (body, { imports = '', ...extra } = {}) => bindings('data.test.p = x', {
  modules: [`package test\n${imports}\np if {\n${body}\n}`],
  ...extra,
});

const fails = (run, code, message) => {
  assert.throws(run, (err) => {
    assert.equal(err.code, code);
    if (message !== undefined) assert.equal(err.message, message);
    return true;
  });
};

test('basic negation in a query: false and failed expressions hold, true ones fail', () => {
  assert.deepEqual(bindings('not false'), ['{}']);
  assert.deepEqual(bindings('not true'), []);
  assert.deepEqual(bindings('not 1 == 2'), ['{}']);
  assert.deepEqual(bindings('not 1 == 1'), []);
  assert.deepEqual(bindings('not 1 = 2'), ['{}']);
  assert.deepEqual(bindings('not null'), []);
  assert.deepEqual(bindings('not 0'), []);
  assert.deepEqual(bindings('not ""'), []);
  assert.deepEqual(bindings('not {1, 2}'), []);
  assert.deepEqual(bindings('not [1, 2][0] == 2'), ['{}']);
  assert.deepEqual(bindings('not count([1, 2]) == 3'), ['{}']);
  assert.deepEqual(bindings('not count([1], 2)'), ['{}']);
  assert.deepEqual(bindings('not count([1], 1)'), []);
});

test('undefined is true, for refs left inside the negation', () => {
  assert.deepEqual(bindings('not input.missing', { input: '{}' }), ['{}']);
  assert.deepEqual(bindings('not input.missing.deep', { input: '{}' }), ['{}']);
  assert.deepEqual(bindings('not data.missing.deep'), ['{}']);
  assert.deepEqual(bindings('not input.missing = 1', { input: '{}' }), ['{}']);
  assert.deepEqual(bindings('not input.x', { input: '{"x":false}' }), ['{}']);
  assert.deepEqual(bindings('not input.x', { input: '{"x":true}' }), []);
  assert.deepEqual(bindings('not data.a[[0]]', { data: '{"a":[1,2]}' }), ['{}']);
});

test('what OPA takes out is evaluated outside: undefined there leaves the literal undefined', () => {
  // A call's ref argument and a nested call are taken out of the negation.
  assert.deepEqual(bindings('not input.missing == 1', { input: '{}' }), []);
  assert.deepEqual(bindings('not count(input.missing) == 2', { input: '{}' }), []);
  assert.deepEqual(bindings('not 1 in input.xs', { input: '{}' }), []);
  assert.deepEqual(bindings('not 1 in [2]'), ['{}']);
  assert.deepEqual(bindings('x := 2; not x in [1, 2]'), []);
  assert.deepEqual(bindings('k := "a"; v := 2; not k, v in {"a": 1}'), ['{"k":"a","v":2}']);
  assert.deepEqual(bindings('k := "a"; v := 1; not k, v in {"a": 1}'), []);
  // In a module `==` is read as `=` first, so the ref stays inside and undefined holds.
  assert.deepEqual(rule('not input.missing == 1', { input: '{}' }), ['{"x":true}']);
  // A module importing the keyword evaluates all of it inside the negation.
  assert.deepEqual(rule('not input.missing == 1', {
    imports: 'import future.keywords.not', input: '{}',
  }), ['{"x":true}']);
});

test('in rules, over base and virtual documents', () => {
  assert.deepEqual(rule('not true = false'), ['{"x":true}']);
  assert.deepEqual(rule('not true = true'), []);
  const modules = ['package test\np if { not q }\nq if { false }\nq := false'];
  assert.deepEqual(bindings('data.test.p = x', { modules }), ['{"x":true}']);
  const set = ['package test\np if { not q.v0 }\nq contains x if { data.b[x] = v }'];
  assert.deepEqual(bindings('data.test.p = x', { modules: set, data: '{}' }), ['{"x":true}']);
  assert.deepEqual(bindings('data.test.p = x', {
    modules: set, data: '{"b":{"v1":"hello"}}',
  }), ['{"x":true}']);
  const hit = ['package test\np if { not q.v1 }\nq contains x if { data.b[x] = v }'];
  assert.deepEqual(bindings('data.test.p = x', {
    modules: hit, data: '{"b":{"v1":"hello"}}',
  }), []);
  assert.deepEqual(bindings('data.test.p = x', {
    modules: ['package test\np if not input.a'], input: '{}',
  }), ['{"x":true}']);
});

test('variables bound around the negation are read inside it, and reordered to be', () => {
  assert.deepEqual(bindings('x = 1; not x = 2'), ['{"x":1}']);
  assert.deepEqual(bindings('x = 1; not x = 1'), []);
  assert.deepEqual(bindings('not x = 1; x = 2'), ['{"x":2}']);
  assert.deepEqual(bindings('not x = 2; x = 2'), []);
  const modules = ['package test\np := a if {\n\tnot a = f(1)\n\ta = f(2)\n}\nf(x) := x'];
  assert.deepEqual(bindings('data.test.p = x', { modules }), ['{"x":2}']);
  const assigned = ['package test\np := y if {\n\ty := "v0"\n\tnot q[y]\n}\n'
    + 'q contains x if { data.b[x] = v }'];
  assert.deepEqual(bindings('data.test.p = x', {
    modules: assigned, data: '{"b":{"v1":"hello"}}',
  }), ['{"x":"v0"}']);
});

test('with some-in and assign around it', () => {
  assert.deepEqual(bindings('some x in [1, 2, 3]; not x == 2'), ['{"x":1}', '{"x":3}']);
  assert.deepEqual(bindings('x := 5; not x > 10'), ['{"x":5}']);
  assert.deepEqual(bindings('x := 5; not x > 1'), []);
  assert.deepEqual(bindings('xs := [x | x := [1, 2][_]; not x == 1]'), ['{"xs":[2]}']);
  assert.deepEqual(bindings('every x in [1, 2] { not x == 3 }'), ['{}']);
  assert.deepEqual(bindings('every x in [1, 2] { not x == 2 }'), []);
});

test('nested negation: an explicit body, a group, a comprehension', () => {
  const fk = { imports: 'import future.keywords' };
  assert.deepEqual(rule('not { input.a; input.b }', { ...fk, input: '{"a":true}' }),
    ['{"x":true}']);
  assert.deepEqual(rule('not { input.a; input.b }', { ...fk, input: '{"a":true,"b":true}' }),
    []);
  assert.deepEqual(rule('not (input.a or input.b)', { ...fk, input: '{"a":true}' }), []);
  assert.deepEqual(rule('not (input.a or input.b)', { ...fk, input: '{}' }), ['{"x":true}']);
  assert.deepEqual(rule('not { not { false } }', fk), []);
  assert.deepEqual(rule('not { not { true } }', fk), ['{"x":true}']);
  assert.deepEqual(rule('not { x := 1; x == 2 }', fk), ['{"x":true}']);
  assert.deepEqual(rule('not [v | v := 1; not v = 2] == [1]', fk), []);
  assert.deepEqual(rule('not [v | v := 1; not v = 1] == [1]', fk), ['{"x":true}']);
  // Without the import the braces are a set term, and a body in them is a parse error.
  assert.deepEqual(bindings('not {true}'), []);
  fails(() => rule('not { input.a; input.b }', { input: '{"a":true}' }), 'rego_parse_error');
  fails(() => bindings('not not true'), 'rego_parse_error');
});

test('unsafe variables and other compile errors', () => {
  fails(() => bindings('not x = 1'), 'rego_unsafe_var_error', 'var x is unsafe');
  fails(() => rule('not x = 1'), 'rego_unsafe_var_error', 'var x is unsafe');
  fails(() => bindings('not input.x[_] = 1', { input: '{"x":[2]}' }),
    'rego_unsafe_var_error', 'var _ is unsafe');
  fails(() => bindings('not data.a[i] == 9; i == 1', { data: '{"a":[5,6]}' }),
    'rego_unsafe_var_error', 'var i is unsafe');
  fails(() => bindings('not x := 1'), 'rego_compile_error',
    'cannot assign vars inside negated expression');
  fails(() => rule('not x := 1'), 'rego_compile_error',
    'cannot assign vars inside negated expression');
  fails(() => bindings('not some x in [1]'), 'rego_parse_error',
    "illegal negation of 'some'");
  fails(() => bindings('not every x in [1] { x > 0 }'), 'rego_parse_error',
    "illegal negation of 'every'");
});

test('errors inside the negation: builtin errors are undefined, conflicts are not', () => {
  assert.deepEqual(bindings('not 1 / 0 == 1'), []);
  fails(() => bindings('not 1 / 0 == 1', { strict: true }), 'eval_builtin_error');
  const modules = ['package test\nq := 1\nq := 2'];
  fails(() => bindings('not data.test.q == 1', { modules }), 'eval_conflict_error');
});

test('with modifiers apply to the whole negated literal', () => {
  assert.deepEqual(bindings('not input.x with input.x as false', { input: '{"x":true}' }),
    ['{}']);
  assert.deepEqual(bindings('not input.x with input.x as true', { input: '{"x":false}' }), []);
  assert.deepEqual(bindings('not data.x == 1 with data.x as 2', { data: '{"x":1}' }), ['{}']);
  assert.deepEqual(bindings('not input.missing == 1 with input as {"missing": 1}',
    { input: '{}' }), []);
});

test('not[0] is a ref over a variable named not, not a negation', () => {
  fails(() => bindings('not[0] = 1'), 'rego_unsafe_var_error', 'var not is unsafe');
  assert.deepEqual(bindings('not [1, 2]'), []);
});
