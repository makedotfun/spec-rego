// L021-not: Negation: `not expr`, undefined as true (DESIGN.md "Leaves"). Expected outcomes are
// OPA v1.23.0's: a negated literal holds once, binding nothing of its own, exactly when the
// expression after `not` has no solution under the bindings around it.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, opts = {}) => JSON.parse(rego({ query, ...opts }));
const bound = (query, opts) => run(query, opts).map((row) => row.bindings?.x);
const rule = (body, { imports = '', input, data, strict } = {}) => {
  const modules = [`package test\n${imports}\np if {\n${body}\n}`];
  return JSON.parse(rego({ modules, query: 'data.test.p = x', input, data, strict }))
    .map((row) => row.bindings.x);
};
const fails = (arg, code, message) => {
  assert.throws(() => rego(arg), (err) => {
    assert.equal(err.code, code);
    if (message !== undefined) assert.equal(err.message, message);
    return true;
  });
};

test('false and undefined hold; every other value fails', () => {
  assert.equal(rego({ query: 'not false' }),
    '[{"expressions":[{"text":"not false","value":true}]}]');
  assert.deepEqual(run('not true'), []);
  assert.deepEqual(run('not 0'), []);
  assert.deepEqual(run('not ""'), []);
  assert.deepEqual(run('not null'), []);
  assert.deepEqual(run('not []'), []);
  assert.deepEqual(run('not {}'), []);
  assert.deepEqual(run('not {1, 2}'), []);
  assert.deepEqual(bound('x := 1; not x == 2'), [1]);
  assert.deepEqual(bound('x := 1; not x == 1'), []);
  assert.deepEqual(run('not input.missing', { input: '{}' }).length, 1);
  assert.deepEqual(run('not input.x', { input: '{"x":false}' }).length, 1);
  assert.deepEqual(run('not input.x', { input: '{"x":0}' }), []);
});

test('undefined rules, false rules and set membership', () => {
  const ask = (module, data) => JSON.parse(rego({ modules: [module], query: 'data.test.p = x', data }))
    .map((row) => row.bindings.x);
  assert.deepEqual(ask('package test\nq if { false }\np if { not data.test.q }'), [true]);
  assert.deepEqual(ask('package test\nq := false\np if { not data.test.q }'), [true]);
  assert.deepEqual(ask('package test\nq := true\np if { not data.test.q }'), []);
  assert.deepEqual(ask('package test\nq contains x if { data.b[x] = v }\np if { not data.test.q.v0 }', '{}'), [true]);
  assert.deepEqual(ask('package test\nq contains x if { data.b[x] = v }\np if { not data.test.q.v2 }',
    '{"b":{"v1":"hello","v2":"goodbye"}}'), []);
  assert.deepEqual(rule('not data.a[[0]]', { data: '{"a":[1,2,3,4]}' }), [true]);
  assert.deepEqual(rule('not data.a[{"b": "c"}]', { data: '{"a":[1,2,3,4]}' }), [true]);
});

test('what OPA lifts out is evaluated outside, unless the keyword is imported', () => {
  // In a query `==` is a call, and its undefined argument is lifted out of the negation, so the
  // literal is undefined; `=` keeps the ref inside, where undefined makes the negation hold.
  assert.deepEqual(run('not input.missing == 1', { input: '{}' }), []);
  assert.equal(run('not input.missing = 1', { input: '{}' }).length, 1);
  assert.deepEqual(run('not [input.missing] == [1]', { input: '{}' }), []);
  assert.deepEqual(run('not 1 in input.missing', { input: '{}' }), []);
  assert.equal(run('not 1 in [2]').length, 1);
  assert.deepEqual(run('not 1, 2 in [2, 3]').length, 1);
  // In a module `==` is read as `=` first, so the same literal holds there.
  assert.deepEqual(rule('not input.missing == 1', { input: '{}' }), [true]);
  // With the keyword imported, all of it is inside the negation.
  const fk = { imports: 'import future.keywords.not' };
  assert.deepEqual(rule('not [input.missing] == [1]', { ...fk, input: '{}' }), [true]);
  assert.deepEqual(rule('not 1 in input.missing', { ...fk, input: '{}' }), [true]);
  assert.deepEqual(rule('not input.missing == 1', { ...fk, input: '{}' }), [true]);
});

test('bindings around the negation, and its compile errors', () => {
  assert.deepEqual(bound('x = 1; not x = 2'), [1]);
  assert.deepEqual(bound('x = 1; not x = 1'), []);
  const modules = ['package test\np := y if { y := "v0"; not data.test.q[y] }'
    + '\nq contains x if { data.b[x] = v }'];
  const data = '{"b":{"v1":"hello","v2":"goodbye"}}';
  assert.deepEqual(JSON.parse(rego({ modules, query: 'data.test.p = x', data }))
    .map((row) => row.bindings.x), ['v0']);
  fails({ query: 'not x = 1' }, 'rego_unsafe_var_error', 'var x is unsafe');
  fails({ query: 'not x := 1' }, 'rego_compile_error', 'cannot assign vars inside negated expression');
  fails({ query: 'not [x] := [1]' }, 'rego_compile_error', 'cannot assign vars inside negated expression');
  fails({ query: 'not not true' }, 'rego_parse_error');
  fails({ query: 'not some x' }, 'rego_parse_error');
  fails({ query: 'not some x in [1]' }, 'rego_parse_error');
  fails({ query: 'not every x in [1] { x > 0 }' }, 'rego_parse_error');
  fails({ query: 'x := not true' }, 'rego_parse_error');
});

test('not over an explicit body and a group, with the keyword imported', () => {
  const fk = { imports: 'import future.keywords.not', input: '{"a":true,"b":false}' };
  assert.deepEqual(rule('not { input.a; input.b }', fk), [true]);
  assert.deepEqual(rule('not { input.a }', fk), []);
  assert.deepEqual(rule('not { false }', fk), [true]);
  assert.deepEqual(rule('not (input.b)', fk), [true]);
  assert.deepEqual(rule('not (input.a)', fk), []);
  assert.deepEqual(rule('not { not { false } }', fk), []);
  assert.deepEqual(rule('not { not { not { false } } }', fk), [true]);
  assert.deepEqual(rule('not { some x in ["a", "b"]; x == "d" }', fk), [true]);
  assert.deepEqual(rule('not { some x in ["a", "b"]; x == "b" }', fk), []);
  // A local the body declares shadows the body's own, and binds nothing outside it.
  assert.deepEqual(rule('a = 2\nnot {\n a := 1\n a == 3\n}\na == 2', fk), [true]);
  assert.deepEqual(rule('a = 2\nnot { some a in [1]; a == 3 }\na == 2', fk), [true]);
  fails({ modules: ['package test\nimport future.keywords.not\np if { not { x = 1 }; x == 1 }'],
    query: 'data.test.p = x' }, 'rego_unsafe_var_error', 'var x is unsafe');
  // The other spellings of the import enable it too.
  assert.deepEqual(rule('not { input.a; input.b }',
    { imports: 'import future.keywords', input: '{"a":true}' }), [true]);
  assert.deepEqual(rule('not { input.a; input.b }',
    { imports: 'import rego.v2', input: '{"a":true}' }), [true]);
  assert.deepEqual(rule('not (input.a or input.b)',
    { imports: 'import rego.v2', input: '{"a":false,"b":false}' }), [true]);
  assert.deepEqual(rule('not { input.a } and true',
    { imports: 'import rego.v2', input: '{"a":false}' }), [true]);
  assert.deepEqual(rule('not input.a and true',
    { imports: 'import rego.v2', input: '{"a":false}' }), [true]);
});

test('without the import, braces and parentheses are terms', () => {
  assert.deepEqual(rule('not {1, 2}'), []);
  assert.deepEqual(rule('not (input.a)', { input: '{"a":false}' }), [true]);
  assert.deepEqual(rule('not (input.a) == true', { input: '{"a":false}' }), [true]);
  assert.deepEqual(run('not {false}'), []);
  fails({ modules: ['package test\np if { not { input.a; input.b } }'], query: 'data.test.p = x',
    input: '{"a":true}' }, 'rego_parse_error');
  fails({ modules: ['package test\nimport future.keywords.not\np if { not {1, 2} }'],
    query: 'data.test.p = x' }, 'rego_parse_error');
  fails({ modules: ['package test\nimport future.keywords.not\np if { not {} }'],
    query: 'data.test.p = x' }, 'rego_parse_error');
  fails({ modules: ['package test\nimport future.keywords.not\np if { not (input.a or input.b) }'],
    query: 'data.test.p = x', input: '{"a":false,"b":false}' }, 'rego_parse_error');
});

test('with modifiers belong to the negated literal as a whole', () => {
  assert.equal(run('not input.x with input as {"x": false}', { input: '{"x":true}' }).length, 1);
  assert.deepEqual(run('not input.x with input as {"x": true}', { input: '{"x":false}' }), []);
  assert.deepEqual(rule('not { input.a } with input as {"a": false}',
    { imports: 'import future.keywords.not', input: '{"a":true}' }), [true]);
  const modules = ['package test\nq := true\np if { not data.test.q with data.test.q as false }'];
  assert.deepEqual(JSON.parse(rego({ modules, query: 'data.test.p = x' }))
    .map((row) => row.bindings.x), [true]);
  const fn = ['package test\nf(x) := x + 1\np if { not f(1) == 2 with data.test.f as 3 }'];
  assert.deepEqual(JSON.parse(rego({ modules: fn, query: 'data.test.p = x' }))
    .map((row) => row.bindings.x), [true]);
});

test('errors inside the negation: builtin errors and conflicts', () => {
  // A lifted call that fails is undefined outside the negation, so the literal fails; strict,
  // the error is the answer. With the keyword imported it is inside, and the negation holds.
  assert.deepEqual(run('not 1/0 == 1'), []);
  fails({ query: 'not 1/0 == 1', strict: true }, 'eval_builtin_error', 'div: divide by zero');
  assert.deepEqual(rule('not 1/0 == 1', { imports: 'import future.keywords.not' }), [true]);
  assert.deepEqual(rule('not { 1/0 == 1 }', { imports: 'import future.keywords.not' }), [true]);
  fails({ modules: ['package test\nimport future.keywords.not\np if { not { 1/0 == 1 } }'],
    query: 'data.test.p = x', strict: true }, 'eval_builtin_error', 'div: divide by zero');
  fails({ modules: ['package test\nq := 1\nq := 2\np if { not data.test.q == 1 }'],
    query: 'data.test.p = x' }, 'eval_conflict_error',
  'rule data.test.q produced conflicting values:\n  1 at module-0.rego:2\n  2 at module-0.rego:3');
  fails({ modules: ['package test\np if { not nosuchfn(1) }'], query: 'data.test.p = x' },
    'rego_type_error', 'undefined function nosuchfn');
});

test('in comprehensions, every bodies, functions and else chains', () => {
  assert.deepEqual(bound('x := [y | y := 1; not y == 2]'), [[1]]);
  assert.deepEqual(bound('x := [y | y := 2; not y == 2]'), [[]]);
  assert.deepEqual(rule('every x in [1, 2] { not x == 3 }'), [true]);
  assert.deepEqual(rule('every x in [1, 2] { not { x == 3 } }',
    { imports: 'import future.keywords.not' }), [true]);
  const fn = ['package test\nf(x) := 1 if { not x == 2 }\np := f(1)'];
  assert.deepEqual(JSON.parse(rego({ modules: fn, query: 'data.test.p = x' }))
    .map((row) => row.bindings.x), [1]);
  const els = ['package test\np := 1 if { input.a } else := 2 if { not input.b }'];
  assert.deepEqual(JSON.parse(rego({ modules: els, query: 'data.test.p = x',
    input: '{"a":false,"b":false}' })).map((row) => row.bindings.x), [2]);
});
