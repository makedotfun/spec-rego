// L021-not: Negation: `not expr`, undefined as true (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's:
// the literal holds once, binding nothing of its own, exactly when the expression has no solution; what OPA takes
// out of a negated expression is evaluated outside it, unless the module imports the keyword.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (body, { imports = '', input = '{"a":true,"b":false,"xs":[1,2],"z":0}', data, strict } = {}) => {
  const modules = [`package test\n${imports}\np if {\n${body}\n}`];
  return JSON.parse(rego({ modules, query: 'data.test.p = x', input, data, strict })).map((row) => row.bindings.x);
};
const query = (q, opts = {}) => JSON.parse(rego({ query: q, ...opts }));
const fails = (fn, code, message) => {
  assert.throws(fn, (err) => {
    assert.equal(err.code, code);
    if (message !== undefined) assert.equal(err.message, message);
    return true;
  });
};

test('false and undefined hold, every other defined value does not', () => {
  assert.deepEqual(run('not false'), [true]);
  assert.deepEqual(run('not input.missing'), [true]);
  assert.deepEqual(run('not input.b'), [true]);
  for (const term of ['true', '0', 'null', '""', '[]', '{}', 'input.a', 'input.xs']) {
    assert.deepEqual(run(`not ${term}`), [], term);
  }
  assert.deepEqual(query('not false'), [{ expressions: [{ text: 'not false', value: true }] }]);
  assert.deepEqual(query('not true'), []);
});

test('bindings inside do not leak, and safety binds what it reads first', () => {
  const modules = ['package test\np := a if {\n\tnot a = 1\n\ta = 2\n}'];
  assert.deepEqual(JSON.parse(rego({ modules, query: 'data.test.p = x' })).map((r) => r.bindings.x), [2]);
  assert.deepEqual(run('x = 1\nnot x == 2\nx == 1'), [true]);
  assert.deepEqual(run('not data.q[x]\nx = "b"', { data: '{"q":{"a":1}}' }), [true]);
  assert.deepEqual(run('not data.q[x]\nx = "a"', { data: '{"q":{"a":1}}' }), []);
  fails(() => run('not x = 1'), 'rego_unsafe_var_error', 'var x is unsafe');
  fails(() => run('not x := 1'), 'rego_compile_error', 'cannot assign vars inside negated expression');
});

test('what OPA takes out is evaluated outside, unless the keyword is imported', () => {
  // A query keeps `==` a call, so its undefined argument is taken out and the literal is undefined; a module
  // reads `==` as `=`, which keeps the ref inside, so the negation holds.
  assert.deepEqual(query('not input.missing == 1', { input: '{}' }), []);
  assert.deepEqual(query('not input.missing = 1', { input: '{}' }).length, 1);
  assert.deepEqual(run('not input.missing == 1'), [true]);
  // A nested call and a ref inside a composite are taken out either way.
  assert.deepEqual(run('not count(input.missing) == 1'), []);
  assert.deepEqual(run('not [input.missing] == [1]'), []);
  assert.deepEqual(run('not 2 in input.missing'), []);
  const imports = 'import future.keywords.not';
  assert.deepEqual(run('not count(input.missing) == 1', { imports }), [true]);
  assert.deepEqual(run('not [input.missing] == [1]', { imports }), [true]);
  assert.deepEqual(run('not input.missing == 1', { imports: 'import future.keywords' }), [true]);
  assert.deepEqual(run('not input.missing == 1', { imports: 'import rego.v2' }), [true]);
});

test('a builtin error inside holds, one taken out does not, strict stops either', () => {
  assert.deepEqual(run('not 1 / input.z'), [true], 'bare call: undefined inside');
  assert.deepEqual(run('not 1 / input.z == 1'), [], 'nested call: taken out, undefined outside');
  fails(() => run('not 1 / input.z', { strict: true }), 'eval_builtin_error', 'div: divide by zero');
  fails(() => run('not 1 / input.z == 1', { strict: true }), 'eval_builtin_error', 'div: divide by zero');
});

test('a conflict inside stops the query, negated or not', () => {
  const modules = ['package test\np if { not data.test.q }\nq := 1\nq := 2'];
  fails(() => rego({ modules, query: 'data.test.p = x' }), 'eval_conflict_error');
});

test('not over a body or a group needs the keyword import', () => {
  const imports = 'import future.keywords.not';
  assert.deepEqual(run('not { input.a; input.b }', { imports }), [true]);
  assert.deepEqual(run('not { input.a; input.xs }', { imports }), []);
  assert.deepEqual(run('not (input.b)', { imports }), [true]);
  assert.deepEqual(run('not { some x in input.xs; x == 3 }', { imports }), [true]);
  assert.deepEqual(run('not { some x in input.xs; x == 2 }', { imports }), []);
  // Without it, a brace is a set term and a parenthesis a parenthesised term.
  assert.deepEqual(run('not {1, 2}'), []);
  assert.deepEqual(run('not (false)'), [true]);
  fails(() => run('not { input.a; input.b }'), 'rego_parse_error');
  fails(() => run('not {1, 2}', { imports }), 'rego_parse_error');
});

test('and, or and with after a negated body', () => {
  assert.deepEqual(run('not { input.b } and input.a', { imports: 'import rego.v2' }), [true]);
  assert.deepEqual(run('not (input.a or input.b)', { imports: 'import rego.v2' }), []);
  assert.deepEqual(run('not { input.a } with input as {"a": false}', { imports: 'import future.keywords.not' }), [true]);
});

test('membership and with under a plain negation', () => {
  assert.deepEqual(run('not 3 in input.xs'), [true]);
  assert.deepEqual(run('not 2 in input.xs'), []);
  assert.deepEqual(run('not input.a with input.a as false'), [true]);
  assert.deepEqual(run('not input.b with input.b as true'), []);
});

test('some, every and a second not are parse errors', () => {
  for (const body of ['not some x in [1]', 'not every x in [1] { x > 0 }', 'not not true', 'not']) {
    fails(() => run(body), 'rego_parse_error', undefined);
  }
});
