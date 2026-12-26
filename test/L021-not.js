// L021-not: negation `not expr`, undefined as true (DESIGN.md "Leaves").
// Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const holds = (query, extra = {}) => rego({ query, ...extra }) !== '[]';
const rule = (body, extra = {}) => rego({
  modules: [`package t\n${extra.imports ?? ''}\np if { ${body} }`],
  query: 'data.t.p = x',
  input: extra.input,
  data: extra.data,
}) !== '[]';
const failsWith = (fn, code, message) => assert.throws(fn,
  (err) => err.name === 'RegoError' && err.code === code && (message === undefined || err.message === message));

test('undefined and false hold; every other value fails', () => {
  assert.equal(holds('not false'), true);
  assert.equal(holds('not input.missing', { input: '{}' }), true);
  assert.equal(holds('not data.q', { data: '{"q":false}' }), true);
  for (const term of ['true', '0', '""', 'null', '[]', '{}', '{1, 2}', 'data.q']) {
    assert.equal(holds(`not ${term}`, { data: '{"q":0}' }), false, term);
  }
  assert.equal(rego({ query: 'not false' }),
    '[{"expressions":[{"text":"not false","value":true}]}]');
});

test('calls, comparisons, unification and membership', () => {
  assert.equal(holds('not 1 == 1'), false);
  assert.equal(holds('not 1 == 2'), true);
  assert.equal(holds('not count([1, 2]) == 2'), false);
  assert.equal(holds('not count([1, 2]) > 2'), true);
  assert.equal(holds('x = 1; not x = 2'), true);
  assert.equal(holds('x = 1; not x = 1'), false);
  assert.equal(holds('not 1 in [1, 2]'), false);
  assert.equal(holds('not 3 in [1, 2]'), true);
  assert.equal(holds('k := "a"; not k, 2 in {"a": 1}'), true);
  assert.equal(holds('not (1 in [2])'), true);
});

test('what OPA lifts out runs outside; a keyword import keeps it inside', () => {
  // In a query `==` is a call, lifted out: an undefined side leaves the literal undefined.
  assert.equal(holds('not input.missing == 1', { input: '{}' }), false);
  // `=` keeps the ref in place: undefined inside the negation holds.
  assert.equal(holds('not input.missing = 1', { input: '{}' }), true);
  // In a module `==` is read as `=` first, so it holds there too.
  assert.equal(rule('not input.missing == 1', { input: '{}' }), true);
  // A nested call is lifted out in a plain module, inside under the keyword import.
  assert.equal(rule('not count(input.x) > 0', { input: '{}' }), false);
  assert.equal(rule('not count(input.x) > 0',
    { imports: 'import future.keywords.not', input: '{}' }), true);
});

test('bindings around it are seen; nothing it binds escapes', () => {
  assert.equal(holds('some x in [1, 2]; not x == 1'), true);
  assert.deepEqual(
    JSON.parse(rego({ query: 'x := [n | some n in [1, 2, 3]; not n == 2]' }))[0].bindings,
    { x: [1, 3] });
  assert.equal(rule('y := "v0"; not data.t.q[y]'), true);
});

test('with modifiers apply to the negated expression', () => {
  assert.equal(holds('not input.x with input as {"x": 1}'), false);
  assert.equal(holds('not input.x with input as {}'), true);
  assert.equal(rule('not { input.a } with input as {"a": true}',
    { imports: 'import future.keywords.not' }), false);
});

test('explicit body and group under a keyword import', () => {
  const imports = 'import future.keywords';
  assert.equal(rule('not { input.a; input.b }', { imports, input: '{"a":true}' }), true);
  assert.equal(rule('not { input.a; input.b }', { imports, input: '{"a":true,"b":true}' }), false);
  assert.equal(rule('not (input.a or input.b)', { imports, input: '{"a":true}' }), false);
  assert.equal(rule('not (input.a or input.b)', { imports, input: '{}' }), true);
  assert.equal(rule('not { some x in input.xs; x > 2 }',
    { imports: 'import future.keywords.not', input: '{"xs":[1,2]}' }), true);
  assert.equal(rule('not { some x in input.xs; x > 2 }',
    { imports: 'import future.keywords.not', input: '{"xs":[1,3]}' }), false);
  assert.equal(rule('not input.a and input.b', { imports, input: '{"b":true}' }), true);
  assert.equal(rule('not { input.a } and input.b', { imports, input: '{"b":true}' }), true);
});

test('errors: assignment, unsafe variables, parse forms, builtin errors', () => {
  failsWith(() => rego({ query: 'not x := 1' }),
    'rego_compile_error', 'cannot assign vars inside negated expression');
  failsWith(() => rego({ query: 'not x = 1' }), 'rego_unsafe_var_error', 'var x is unsafe');
  failsWith(() => rego({ query: 'not some x' }), 'rego_parse_error');
  failsWith(() => rego({ query: 'not every x in [1] { x > 0 }' }), 'rego_parse_error');
  failsWith(() => rego({ query: 'not not true' }), 'rego_parse_error');
  failsWith(() => rego({ query: 'not nosuchfn(1)' }),
    'rego_type_error', 'undefined function nosuchfn');
  // A builtin error is undefined (so the negation holds nowhere: the call is lifted out)
  // unless strict, where it is the query's error.
  assert.equal(holds('not 1 / 0 == 1'), false);
  failsWith(() => rego({ query: 'not 1 / 0 == 1', strict: true }),
    'eval_builtin_error', 'div: divide by zero');
});
