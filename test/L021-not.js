// L021-not: Negation: `not expr`, undefined as true (DESIGN.md "Leaves"). Expected
// outcomes are OPA v1.23.0's: a negated literal holds once, binding nothing, exactly
// when its expression has no solution; in a module that imports the keyword the braces
// or parentheses after `not` hold a body or a group, a scope of its own.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

function run(body, { imports = '', input = '{"a":true,"xs":[1,2]}', strict } = {}) {
  const source = `package test\n${imports}\np if {\n${body}\n}`;
  const rows = JSON.parse(rego({ modules: [source], query: 'data.test.p = x', input, strict }));
  return rows.map(({ bindings }) => bindings.x);
}
function fails(body, code, message, opts) {
  let thrown = null;
  try {
    run(body, opts);
  } catch (err) {
    thrown = err;
  }
  assert.equal(thrown?.code, code);
  if (message !== undefined) assert.equal(thrown?.message, message);
}
const NOT = { imports: 'import future.keywords.not' };

test('a plain not negates one expression: false and undefined do not hold', () => {
  assert.deepEqual(run('not false'), [true]);
  assert.deepEqual(run('not true'), []);
  assert.deepEqual(run('not null'), []);
  assert.deepEqual(run('not 0'), []);
  assert.deepEqual(run('not input.missing'), [true]);
  assert.deepEqual(run('not input.a'), []);
  assert.deepEqual(run('not 1 == 2'), [true]);
  assert.deepEqual(run('not 3 in [1, 2]'), [true]);
  assert.deepEqual(run('not 0, 2 in [1, 2]'), [true]);
  assert.deepEqual(run('x := 2\nnot x == 1'), [true]);
});

test('some, every and a second not are no expression', () => {
  fails('not some x', 'rego_parse_error');
  fails('not some x in [1]', 'rego_parse_error');
  fails('not every x in [1] { x == 1 }', 'rego_parse_error');
  fails('not not input.a', 'rego_parse_error');
  fails('not x := 1', 'rego_compile_error', 'cannot assign vars inside negated expression');
});

test('without the import, braces and parentheses keep their term reading', () => {
  assert.deepEqual(run('not {1, 2}'), []);
  assert.deepEqual(run('not {}'), []);
  assert.deepEqual(run('not (input.missing)'), [true]);
  assert.deepEqual(run('not (1) == 2'), [true]);
  // A ref inside a composite is taken out of the negation, so an undefined one leaves
  // the literal undefined rather than holding.
  assert.deepEqual(run('not [input.missing]'), []);
  assert.deepEqual(run('not [input.missing]', NOT), [true]);
  fails('not { input.a; input.b }', 'rego_parse_error');
  fails('not { input.a; input.b }', 'rego_parse_error', undefined,
    { imports: 'import rego.v1' });
  fails('not { input.a; input.b }', 'rego_parse_error', undefined,
    { imports: 'import future.keywords.every' });
});

test('with the import, not holds a body or a group', () => {
  for (const imports of ['import future.keywords.not', 'import future.keywords', 'import rego.v2']) {
    assert.deepEqual(run('not { input.a; input.b }', { imports }), [true]);
    assert.deepEqual(run('not { input.a; input.xs[_] == 2 }', { imports }), []);
  }
  assert.deepEqual(run('not (input.b or input.c)', { imports: 'import future.keywords' }), [true]);
  assert.deepEqual(run('not { input.a and input.b }', { imports: 'import future.keywords' }), [true]);
  assert.deepEqual(run('not { not { true } }', NOT), [true]);
  assert.deepEqual(run('not { not { false } }', NOT), []);
  fails('not {}', 'rego_parse_error', undefined, NOT);
  fails('not ()', 'rego_parse_error', undefined, NOT);
  fails('not {1, 2}', 'rego_parse_error', undefined, NOT);
  fails('not (input.a or input.b)', 'rego_parse_error', undefined, NOT);
});

test('a not-body is a scope of its own, and nothing bound there escapes', () => {
  assert.deepEqual(run('y = 2\nnot { y := 1; y == 3 }\ny == 2', NOT), [true]);
  assert.deepEqual(run('y := 1\nnot { some y in [2]; y == 3 }\ny == 1', NOT), [true]);
  assert.deepEqual(run('not { some y in input.xs; y == 9 }', NOT), [true]);
  assert.deepEqual(run('not { y = input.xs[_]; y == 9 }', NOT), [true]);
  fails('not { x = 1 }\nx == 1', 'rego_unsafe_var_error', 'var x is unsafe', NOT);
  fails('not { x > 1 }', 'rego_unsafe_var_error', 'var x is unsafe', NOT);
  fails('not { some x; true }', 'rego_compile_error', 'declared var x unused', NOT);
  fails('not { x := 1; x := 2; x == 1 }', 'rego_compile_error', 'var x assigned above', NOT);
});

test('with negates under the replaced document, plain and over a body', () => {
  assert.deepEqual(run('not input.a with input as {}'), [true]);
  assert.deepEqual(run('not input.a with input as {"a": true}', { input: '{}' }), []);
  assert.deepEqual(run('not { input.a } with input as {}', NOT), [true]);
  assert.deepEqual(run('not { input.a } with input as {"a": true}', { ...NOT, input: '{}' }), []);
  assert.deepEqual(run('not { input.a with input as {"a": true} }', { ...NOT, input: '{}' }), []);
});

test('and and or chain around a negated literal', () => {
  assert.deepEqual(run('not input.b and input.a', { imports: 'import future.keywords.and' }), [true]);
  assert.deepEqual(run('not { input.b } and input.a',
    { imports: 'import future.keywords.not\nimport future.keywords.and' }), [true]);
  assert.deepEqual(run('not (input.b or input.c) and input.a',
    { imports: 'import future.keywords' }), [true]);
  fails('not input.b with input as {} and input.a', 'rego_parse_error', undefined,
    { imports: 'import future.keywords.and' });
});

test('a query imports nothing, so its braces keep their term reading', () => {
  const ask = (query, input = '{}') => JSON.parse(rego({ query, input })).length;
  assert.equal(ask('not input.a'), 1);
  assert.equal(ask('not input.a', '{"a":true}'), 0);
  assert.equal(ask('not {true}'), 0);
  assert.equal(ask('not input.missing = 1'), 1);
  assert.equal(ask('not input.missing == 1'), 0);
  assert.throws(() => ask('not { true; false }'), (err) => err.code === 'rego_parse_error');
});

test('a builtin failure inside a not-body leaves it undefined, strict stops', () => {
  assert.deepEqual(run('not { count(input.x) == 1 }', { ...NOT, input: '{"x":1}' }), [true]);
  fails('not { count(input.x) == 1 }', 'eval_type_error', undefined,
    { ...NOT, input: '{"x":1}', strict: true });
});
