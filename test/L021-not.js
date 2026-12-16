// L021-not: negation `not expr`, undefined as true (DESIGN.md "Leaves"). Expected outcomes are
// OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (modules, query = 'data.test.p = x', extra = {}) => rego({ modules, query, ...extra });
const holds = (body, extra = {}, imp = '') => {
  const rows = JSON.parse(run([`package test\n${imp}\np if {\n${body}\n}\n`], 'data.test.p = x', extra));
  return rows.length === 1 && rows[0].bindings.x === true;
};

test('undefined and false hold, defined and true do not', () => {
  assert.equal(holds('not input.x'), true);
  assert.equal(holds('not input.x', { input: '{"x": 1}' }), false);
  assert.equal(holds('not input.x', { input: '{"x": false}' }), true);
  assert.equal(holds('not input.x = 1', { input: '{"x": 2}' }), true);
  assert.equal(holds('not input.x = 1', { input: '{"x": 1}' }), false);
  assert.equal(holds('not true'), false);
  assert.equal(holds('not false'), true);
  assert.equal(holds('not null'), false);
  assert.equal(holds('not 0'), false);
  assert.equal(holds('not {1, 2}'), false);
  assert.equal(holds('not (input.x)', { input: '{}' }), true);
});

test('bindings around the negation are seen inside, none escape it', () => {
  assert.equal(holds('y := "a"; not input.o[y] = 1', { input: '{"o": {"a": 1}}' }), false);
  assert.equal(holds('y := "b"; not input.o[y] = 1', { input: '{"o": {"a": 1}}' }), true);
  assert.equal(holds('i := 0; not input.xs[i] = 9', { input: '{"xs": [1, 2]}' }), true);
  assert.equal(holds('i := 1; not input.xs[i] = 2', { input: '{"xs": [1, 2]}' }), false);
});

test('a negated member call is undefined when its domain is', () => {
  assert.equal(holds('not 1 in input.xs'), false);
  assert.equal(holds('not 9 in input.xs', { input: '{"xs": [1, 2]}' }), true);
  assert.equal(holds('not 1 in input.xs', { input: '{"xs": [1, 2]}' }), false);
});

test('with modifiers apply to the negated literal', () => {
  assert.equal(holds('not input.x with input as {"x": 1}'), false);
  assert.equal(holds('not input.x with input as {}'), true);
});

test('the keyword import reads an explicit body and a group', () => {
  for (const imp of ['import future.keywords.not', 'import future.keywords', 'import rego.v2']) {
    assert.equal(holds('not { input.x; input.y }', { input: '{"x": true}' }, imp), true);
    assert.equal(holds('not { input.x; input.y }', { input: '{"x": true, "y": true}' }, imp), false);
    assert.equal(holds('not (input.x == 1)', { input: '{"x": 2}' }, imp), true);
    assert.equal(holds('x := 1; not { x = 2 }', {}, imp), true);
  }
  assert.equal(holds('not { input.x } or input.y', { input: '{"y": true}' }, 'import future.keywords'), true);
  assert.equal(holds('not input.x and input.y', { input: '{"y": true}' }, 'import future.keywords'), true);
});

test('negation in a query', () => {
  assert.equal(JSON.parse(run([], 'not input.x', { input: '{}' })).length, 1);
  assert.equal(JSON.parse(run([], 'not input.x', { input: '{"x": 1}' })).length, 0);
  assert.equal(JSON.parse(run([], 'not input.x')).length, 1);
});

test('assigning inside a negation is a compile error', () => {
  assert.throws(
    () => run(['package test\np if { not x := 1 }\n']),
    (err) => err.code === 'rego_compile_error' && /cannot assign vars inside negated expression/.test(err.message),
  );
});
