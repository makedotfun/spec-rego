// L049-sets: `&`, `|`, intersection, union (DESIGN.md "Builtins", "Where OPA v1.23.0 decides"). Expected
// outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, extra = {}) => rego({ query, ...extra });
const value = (query, extra) => JSON.parse(run(query, extra))[0].expressions[0].value;

test('and keeps the common elements, or every element', () => {
  assert.deepEqual(value('{1, 2, 3} & {2, 3, 4}'), [2, 3]);
  assert.deepEqual(value('{1, 2} | {2, 3}'), [1, 2, 3]);
  assert.deepEqual(value('{[1], [2]} & {[2], [3]}'), [[2]]);
  assert.deepEqual(value('set() & {1}'), []);
});

test('intersection and union fold over a set of sets', () => {
  assert.deepEqual(value('intersection({{1, 2}, {2, 3}, {2}})'), [2]);
  assert.deepEqual(value('union({{1}, {2, 3}, set()})'), [1, 2, 3]);
  assert.deepEqual(value('intersection(set())'), []);
  assert.deepEqual(value('union(set())'), []);
});

test('a non-set operand is undefined, and an error when strict', () => {
  assert.equal(run('input.xs & {1} = x', { input: '{"xs": [1]}' }), '[]');
  assert.throws(() => run('intersection(input.xs) = x', { input: '{"xs": [[1], 2]}', strict: true }), (err) => {
    assert.deepEqual([err.name, err.code], ['RegoError', 'eval_type_error']);
    return true;
  });
});
