// L021-not: `not expr`, undefined as true (DESIGN.md "Leaves").
// Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bindings = (query, extra = {}) => JSON.parse(rego({ query, ...extra }))
  .map((row) => JSON.stringify(row.bindings ?? {}));

const rule = (body, { imports = '', input, data } = {}) => {
  const modules = [`package test\n${imports}p if {\n${body}\n}`];
  return bindings('data.test.p = x', { modules, input, data });
};

const fails = (query, code, message, extra = {}) => {
  assert.throws(() => rego({ query, ...extra }), (err) => {
    assert.equal(err.code, code);
    if (message !== undefined) assert.equal(err.message, message);
    return true;
  });
};

test('false and undefined hold; any other value fails', () => {
  assert.deepEqual(bindings('not false'), ['{}']);
  assert.deepEqual(bindings('not true'), []);
  assert.deepEqual(bindings('not 0'), []);
  assert.deepEqual(bindings('not null'), []);
  assert.deepEqual(bindings('not input.missing', { input: '{}' }), ['{}']);
  assert.deepEqual(bindings('not input.x', { input: '{"x":false}' }), ['{}']);
  assert.deepEqual(bindings('not input.x', { input: '{"x":true}' }), []);
  assert.deepEqual(bindings('not input.a.b', { input: '{}' }), ['{}']);
  assert.deepEqual(bindings('not data.missing'), ['{}']);
  assert.deepEqual(bindings('not data.x', { data: '{"x":false}' }), ['{}']);
});

test('negated equality, calls and membership', () => {
  assert.deepEqual(bindings('x = 1; not x == 2'), ['{"x":1}']);
  assert.deepEqual(bindings('x = 1; not x == 1'), []);
  assert.deepEqual(bindings('x = 1; not x = 2'), ['{"x":1}']);
  assert.deepEqual(bindings('not count([1]) == 2'), ['{}']);
  assert.deepEqual(bindings('not count([1]) == 1'), []);
  assert.deepEqual(bindings('x = 3; not x in [1, 2]'), ['{"x":3}']);
  assert.deepEqual(bindings('x = 1; not x in [1, 2]'), []);
  assert.deepEqual(bindings('not 2 < 1'), ['{}']);
  assert.deepEqual(bindings('not 1 < 2'), []);
});

test('bindings inside do not escape; safety reorders around it', () => {
  assert.deepEqual(bindings('x = [1, 2][_]; not x == 2'), ['{"x":1}']);
  assert.deepEqual(bindings('not x = 1; x = 2'), ['{"x":2}']);
  assert.deepEqual(bindings('not x == 1; x = 2'), ['{"x":2}']);
  fails('not x = 1', 'rego_unsafe_var_error', 'var x is unsafe');
  fails('not x == 1', 'rego_unsafe_var_error', 'var x is unsafe');
  fails('not x := 1', 'rego_compile_error', 'cannot assign vars inside negated expression');
});

test('what is taken out is evaluated outside, unless the keyword is imported', () => {
  // A query keeps `==` a call, so the undefined ref is lifted out and the literal is undefined.
  assert.deepEqual(bindings('not input.missing == 1', { input: '{}' }), []);
  assert.deepEqual(bindings('not input.missing = 1', { input: '{}' }), ['{}']);
  // In a rule `==` reads as `=`, so the negation holds either way.
  assert.deepEqual(rule('not input.missing == 1', { input: '{}' }), ['{"x":true}']);
  assert.deepEqual(rule('not 1 / 0 == 1'), []);
  assert.deepEqual(rule('not 1 / 0 == 1', { imports: 'import future.keywords.not\n' }), ['{"x":true}']);
  fails('not 1 / 0 == 1', 'eval_builtin_error', 'div: divide by zero', { strict: true });
});

test('with some, every and with', () => {
  assert.deepEqual(bindings('some x; x = 1; not x == 2'), ['{"x":1}']);
  assert.deepEqual(bindings('some x; not x == 1; x = 2'), ['{"x":2}']);
  assert.deepEqual(bindings('some x in [1, 2]; not x == 2'), ['{"x":1}']);
  assert.deepEqual(bindings('every x in [1, 2] { not x == 3 }'), ['{}']);
  assert.deepEqual(bindings('every x in [1, 2] { not x == 2 }'), []);
  assert.deepEqual(bindings('not input.x with input.x as false', { input: '{"x":true}' }), ['{}']);
  assert.deepEqual(bindings('not input.x with input.x as true', { input: '{"x":false}' }), []);
});

test('an explicit body and a group, where the keyword is imported', () => {
  const not = 'import future.keywords.not\n';
  assert.deepEqual(rule('not {\ninput.a\ninput.b\n}', { imports: not, input: '{"a":true}' }), ['{"x":true}']);
  assert.deepEqual(rule('not {\ninput.a\ninput.b\n}', { imports: not, input: '{"a":true,"b":true}' }), []);
  assert.deepEqual(rule('not { input.a; input.b }', { imports: 'import rego.v2\n', input: '{"a":true}' }),
    ['{"x":true}']);
  assert.deepEqual(rule('not (input.a or input.b)', { imports: 'import future.keywords\n', input: '{"a":false}' }),
    ['{"x":true}']);
  assert.deepEqual(rule('not (input.a or input.b)', { imports: 'import future.keywords\n', input: '{"a":true}' }), []);
  // Without the import the braces are a set and the parentheses a term.
  assert.deepEqual(bindings('not {1, 2} == {1}'), ['{}']);
  assert.deepEqual(bindings('not {1, 2} == {1, 2}'), []);
  assert.deepEqual(bindings('not (1 == 2)'), ['{}']);
  assert.deepEqual(bindings('not (1 == 1)'), []);
  fails('data.test.p = x', 'rego_parse_error', undefined,
    { modules: ['package test\np if { not { input.a; input.b } }'], input: '{"a":true}' });
});

test('some, every and a second not are no negated expression', () => {
  fails('not some x', 'rego_parse_error');
  fails('not some x in [1]', 'rego_parse_error');
  fails('not every x in [1] { x == 1 }', 'rego_parse_error');
  fails('not not true', 'rego_parse_error');
  fails('not', 'rego_parse_error');
});
