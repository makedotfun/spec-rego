// L021-not: Negation: `not expr`, undefined as true (DESIGN.md "Leaves"). Expected outcomes are
// OPA v1.23.0's: the literal holds once, binding nothing, exactly when its expression has no
// solution; `not { ... }` and `not (...)` are a body and a group only where the keyword is imported.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

function run(body, opts = {}) {
  const head = opts.imports ? `${opts.imports}\n` : '';
  const source = `package test\n${head}p if {\n${body}\n}`;
  const answer = rego({
    modules: [source],
    query: 'data.test.p = x',
    input: opts.input ?? '{"a":true,"b":false,"x":5}',
    strict: opts.strict,
  });
  return JSON.parse(answer).flatMap((row) => (row.bindings ? [row.bindings.x] : []));
}

function fails(body, code, message, opts) {
  let caught = null;
  try {
    run(body, opts);
  } catch (err) {
    caught = err;
  }
  assert.equal(caught?.code, code, `expected ${code}, got ${caught}`);
  if (message !== undefined) assert.equal(caught.message, message);
}

test('false and undefined hold, every other value does not', () => {
  assert.deepEqual(run('not false'), [true]);
  assert.deepEqual(run('not true'), []);
  assert.deepEqual(run('not null'), []);
  assert.deepEqual(run('not 0'), []);
  assert.deepEqual(run('not ""'), []);
  assert.deepEqual(run('not input.b'), [true]);
  assert.deepEqual(run('not input.a'), []);
  assert.deepEqual(run('not input.zzz'), [true]);
  assert.deepEqual(run('not input.zzz.deeper'), [true]);
});

test('calls, comparisons and membership', () => {
  assert.deepEqual(run('not startswith("a", "b")'), [true]);
  assert.deepEqual(run('not startswith("a", "a")'), []);
  assert.deepEqual(run('not input.x > 10'), [true]);
  assert.deepEqual(run('not input.x > 0'), []);
  assert.deepEqual(run('not 1 in [2, 3]'), [true]);
  assert.deepEqual(run('not 1 in [1, 3]'), []);
  assert.deepEqual(run('not "a", 1 in {"a": 1}'), []);
  assert.deepEqual(run('not "a", 2 in {"a": 1}'), [true]);
});

test('what is lifted out is evaluated outside, in a module and in a query', () => {
  assert.deepEqual(run('not input.zzz == 1'), [true]);
  assert.deepEqual(run('not input.zzz = 1'), [true]);
  assert.deepEqual(run('not count(input.zzz) == 0'), []);
  const ask = (query, strict) => JSON.parse(rego({ query, strict })).map((row) => row.expressions[0].value);
  assert.deepEqual(ask('not input.zzz = 1'), [true]);
  assert.deepEqual(ask('not input.zzz == 1'), []);
});

test('bindings around it are read, bindings inside it do not escape', () => {
  assert.deepEqual(run('x := [1, 2][_]\nnot x == 1\nx == 2'), [true]);
  fails('not x = 1', 'rego_unsafe_var_error', 'var x is unsafe');
  fails('not x := 1', 'rego_compile_error', 'cannot assign vars inside negated expression');
});

test('a builtin error is undefined unless strict', () => {
  assert.deepEqual(run('not 1 / 0 == 0'), []);
  fails('not 1 / 0 == 0', 'eval_builtin_error', 'div: divide by zero', { strict: true });
});

test('with modifiers apply to the negated literal', () => {
  assert.deepEqual(run('not input.a with input as {"a": false}'), [true]);
  assert.deepEqual(run('not input.a with input as {"a": true}'), []);
});

test('not over a body and a group, where the keyword is imported', () => {
  const imports = 'import future.keywords';
  assert.deepEqual(run('not { input.a\ninput.b }', { imports }), [true]);
  assert.deepEqual(run('not { input.a }', { imports }), []);
  assert.deepEqual(run('not { input.b }', { imports }), [true]);
  assert.deepEqual(run('not (input.a or input.b)', { imports }), []);
  assert.deepEqual(run('not (input.b or input.zzz)', { imports }), [true]);
  assert.deepEqual(run('not { input.a and input.b }', { imports: 'import rego.v2' }), [true]);
  assert.deepEqual(run('not { false }', { imports: 'import future.keywords.not' }), [true]);
});

test('without the import the braces and parentheses are terms', () => {
  assert.deepEqual(run('not {1, 2}'), []);
  assert.deepEqual(run('not (input.b)'), [true]);
  assert.deepEqual(run('not (input.a)'), []);
  fails('not { input.a\ninput.b }', 'rego_parse_error');
  fails('not (input.a or input.b)', 'rego_parse_error');
});

test('parse errors', () => {
  fails('not', 'rego_parse_error');
  fails('not not input.a', 'rego_parse_error');
  fails('not some x in [1]', 'rego_parse_error');
  fails('not every x in [1] { x > 0 }', 'rego_parse_error');
});
