// L021-not: negation `not expr` (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, opts = {}) => JSON.parse(rego({ modules: [], query, ...opts }));
const holds = (query, opts) => run(query, opts).length;
const rule = (body, { imports = '', input } = {}) => {
  const modules = [`package test\n${imports}\np if {\n${body}\n}`];
  return JSON.parse(rego({ modules, query: 'data.test.p = x', input })).map((row) => row.bindings.x);
};
const fails = (query, code, opts) => {
  assert.throws(() => run(query, opts), (err) => err.name === 'RegoError' && err.code === code);
};

test('false and undefined hold, a defined non-false value does not', () => {
  assert.equal(holds('not false'), 1);
  assert.equal(holds('not true'), 0);
  assert.equal(holds('not 0'), 0);
  assert.equal(holds('not ""'), 0);
  assert.equal(holds('not null'), 0);
  assert.equal(holds('not input.missing', { input: '{}' }), 1);
  assert.equal(holds('not input.a', { input: '{"a":false}' }), 1);
  assert.equal(holds('not input.a', { input: '{"a":true}' }), 0);
  assert.equal(holds('not 1 == 2'), 1);
  assert.equal(holds('not 1 == 1'), 0);
  assert.equal(holds('not true = false'), 1);
  assert.equal(holds('not true = true'), 0);
});

test('what is taken out of the expression is evaluated outside it', () => {
  // A ref left in place is undefined inside the negation, which then holds; a call's
  // arguments are taken out, so an undefined one leaves the literal undefined.
  assert.equal(holds('not input.missing = 1', { input: '{}' }), 1);
  assert.equal(holds('not input.missing == 1', { input: '{}' }), 0);
  assert.equal(holds('not count(input.missing) == 1', { input: '{}' }), 0);
  assert.equal(holds('not 1 in input.xs', { input: '{}' }), 0);
  assert.equal(holds('not 1 in [2]'), 1);
  // In a module `==` is read as `=`; importing the keyword evaluates all of it inside.
  assert.deepEqual(rule('not input.missing == 1', { input: '{}' }), [true]);
  assert.deepEqual(rule('not 1 in input.xs', { imports: 'import future.keywords.not', input: '{}' }), [true]);
  assert.deepEqual(rule('not 1 in input.xs', { input: '{}' }), []);
});

test('bindings around the negation, and none escaping it', () => {
  assert.deepEqual(rule('y := "v0"\nnot data.test.q[y]', { input: '{}' }), [true]);
  assert.equal(holds('x := 2; not x == 1'), 1);
  assert.equal(holds('not x = 1; x = 2'), 1);
  assert.equal(holds('not input.a[x]; x = 1', { input: '{"a":[1]}' }), 1);
  fails('not x == 1', 'rego_unsafe_var_error');
  fails('not x := 1', 'rego_compile_error');
});

test('explicit bodies and groups where the keyword is imported', () => {
  const imports = 'import future.keywords';
  assert.deepEqual(rule('not { input.a; input.b }', { imports, input: '{"a":true}' }), [true]);
  assert.deepEqual(rule('not { input.a; input.b }', { imports, input: '{"a":true,"b":true}' }), []);
  assert.deepEqual(rule('not (input.a or input.b)', { imports, input: '{"a":false}' }), [true]);
  assert.deepEqual(rule('not (input.a or input.b)', { imports, input: '{"b":true}' }), []);
  // Without the import, braces are a set term and parentheses a parenthesised term.
  assert.equal(holds('not {1, 2}'), 0);
  assert.equal(holds('not (1 == 2)'), 1);
});

test('with modifiers, membership and builtin errors', () => {
  assert.equal(holds('not input.a with input as {}', { input: '{"a":1}' }), 1);
  assert.equal(holds('not input.a with input.a as 1', { input: '{}' }), 0);
  assert.equal(holds('not "foo" in ["fox"]'), 1);
  assert.equal(holds('not 1/0 == 1'), 0);
  fails('not 1/0 == 1', 'eval_builtin_error', { strict: true });
  fails('not some x', 'rego_parse_error');
  fails('not not true', 'rego_parse_error');
});
