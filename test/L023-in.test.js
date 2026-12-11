// L023-in: Membership: `x in xs` and `k, v in xs` (DESIGN.md "Where OPA v1.23.0 decides"). Expected outcomes
// are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, extra = {}) => rego({ query, ...extra });
const value = (query, extra) => JSON.parse(run(query, extra))[0].expressions[0].value;
const rule = (body, extra = {}) => JSON.parse(rego({
  modules: [`package test\n\np := x if {\n${body}\n}\n`],
  query: 'data.test.p = x',
  data: '{}',
  ...extra,
}));

test('membership answers true or false as a term', () => {
  assert.equal(value('2 in [1, 2, 3]'), true);
  assert.equal(value('4 in [1, 2, 3]'), false);
  assert.equal(value('1 in {"a": 1, "b": 2}'), true);
  assert.equal(value('1 in "foo"'), false);
  assert.equal(value('1 in 1'), false);
  assert.equal(run('1 in input.missing = x', { input: '{}' }), '[]');
});

test('membership iterates a collection bound by unification', () => {
  const contains = JSON.parse(rego({
    modules: ['package test\n\np contains x if {\n\t[10, 20][_] = v\n\tv in [10, 20]\n\tx := v\n}\n'],
    query: 'data.test.p = x',
    data: '{}',
  }));
  assert.deepEqual(contains, [{ bindings: { x: [10, 20] }, expressions: [{ text: 'data.test.p = x', value: true }] }]);
  assert.throws(() => rule('\tv in [10, 20]\n\tx := v'), (err) => {
    assert.deepEqual([err.name, err.code, err.message], ['RegoError', 'rego_unsafe_var_error', 'var v is unsafe']);
    return true;
  });
});

test('the three-argument form checks key and value together', () => {
  assert.equal(value('("a", 2 in {"a": 2, "b": 3})'), true);
  assert.equal(value('("b", 2 in {"a": 2, "b": 3})'), false);
  assert.equal(value('(0, 10 in [10, 20])'), true);
  assert.equal(value('(1, 10 in [10, 20])'), false);
  assert.equal(value('(5, 5 in {5, 6})'), true);
  assert.equal(value('(5, 6 in {5, 6})'), false);
});

test('membership chains left-associatively', () => {
  assert.equal(value('(1, 2 in [2] in [false, true])'), true);
  assert.equal(value('2 in [1, 2] in [true]'), true);
});
