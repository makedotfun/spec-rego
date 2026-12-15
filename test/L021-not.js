// L021-not: negation as failure, including lifted terms and explicit bodies.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, extra = {}) => rego({ query, ...extra });
const holds = (query, extra) => JSON.parse(run(query, extra)).length > 0;

test('false and undefined hold; every other defined value does not', () => {
  assert.equal(holds('not false'), true);
  assert.equal(holds('not input.missing', { input: '{}' }), true);
  for (const term of ['true', '0', 'null', '""', '[]', '{}', '{1, 2}']) {
    assert.equal(holds(`not ${term}`), false, term);
  }
});

test('lifted query terms differ from a ref left inside unification', () => {
  assert.equal(holds('not input.missing == 1', { input: '{}' }), false);
  assert.equal(holds('not input.missing = 1', { input: '{}' }), true);
  assert.equal(holds('not count(input.missing) == 1', { input: '{}' }), false);
});

test('calls, membership, parentheses and with', () => {
  assert.equal(holds('x := 1; not x in [2, 3]'), true);
  assert.equal(holds('x := 1; not 0, x in [2]'), true);
  assert.equal(holds('not (1 == 2)'), true);
  assert.equal(holds('not input.a with input as {}', { input: '{"a":true}' }), true);
  assert.equal(holds('not input.a with input as {"a": true}', { input: '{}' }), false);
  const modules = ['package t\nf(x) := x\np if { not f(1) == 2 }'];
  assert.equal(holds('data.t.p', { modules }), true);
});

test('an explicit body under the future keyword', () => {
  const modules = ['package t\nimport future.keywords.not\np if { not { input.a; input.b } }'];
  assert.equal(holds('data.t.p', { modules, input: '{"a":true}' }), true);
  assert.equal(holds('data.t.p', { modules, input: '{"a":true,"b":true}' }), false);
});

test('assignment and malformed negation keep their errors', () => {
  assert.throws(() => run('x := 1; not y := x'), (err) => (
    err.code === 'rego_compile_error'
    && err.message === 'cannot assign vars inside negated expression'
  ));
  for (const query of ['not not true', 'not some x']) {
    assert.throws(() => run(query), (err) => err.code === 'rego_parse_error', query);
  }
});

test('strict builtin errors still stop the query', () => {
  assert.equal(holds('not 1/0 == 1'), false);
  assert.throws(() => run('not 1/0 == 1', { strict: true }), (err) => (
    err.code === 'eval_builtin_error' && err.message === 'div: divide by zero'
  ));
});
