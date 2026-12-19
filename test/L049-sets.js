import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';
const bound = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings?.x);
test('and/or/intersection/union', () => {
  assert.deepEqual(bound('x := {1,2,3} & {2,4}'), [[2]]);
  assert.deepEqual(bound('x := {1,2} | {2,3}'), [[1, 2, 3]]);
  assert.deepEqual(bound('x := intersection({{1,2,3},{2,3},{3}})'), [[3]]);
  assert.deepEqual(bound('x := intersection(set())'), [[]]);
  assert.deepEqual(bound('x := union({{1},{2,3}})'), [[1, 2, 3]]);
  assert.deepEqual(bound('x := union(set())'), [[]]);
  assert.deepEqual(bound('x := {1} & input.y', { input: '{"y":5}' }), []);
  assert.throws(() => rego({ query: 'x := intersection(input.y)', input: '{"y":[1]}', strict: true }), { code: 'eval_type_error' });
});
