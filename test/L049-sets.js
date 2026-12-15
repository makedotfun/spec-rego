// L049-sets: &, |, intersection, union over sets, elements matched by value.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';
const run = (q, opts = {}) => JSON.parse(rego({ query: q, ...opts })).map((r) => r.bindings.x);

test('& keeps common elements, | keeps either', () => {
  assert.deepEqual(run('x = {1, 2, 3} & {2, 3, 4} == {2, 3}'), [true]);
  assert.deepEqual(run('x = {1, 2} | {2, 3} == {1, 2, 3}'), [true]);
  assert.deepEqual(run('x = {1, 2} & {3, 4} == set()'), [true]);
  assert.deepEqual(run('x = set() | set() == set()'), [true]);
  assert.deepEqual(run('x = {"a", [1], {"k": 1}} & {[1], {"k": 1}, "b"} == {[1], {"k": 1}}'), [true]);
  assert.deepEqual(run('x = {{1, 2}} | {{2, 1}} == {{1, 2}}'), [true]);
  assert.deepEqual(run('x = {1, "a", null, true} & {true, 1} == {1, true}'), [true]);
});

test('intersection and union fold over a set of sets', () => {
  assert.deepEqual(run('x = intersection(set()) == set()'), [true]);
  assert.deepEqual(run('x = union(set()) == set()'), [true]);
  assert.deepEqual(run('x = intersection({{1, 2, 3}, {2, 3}, {3, 4}}) == {3}'), [true]);
  assert.deepEqual(run('x = intersection({{1}, {2}}) == set()'), [true]);
  assert.deepEqual(run('x = intersection({{"a", "b"}}) == {"a", "b"}'), [true]);
  assert.deepEqual(run('x = union({{1, 2}, {2, 3}, set()}) == {1, 2, 3}'), [true]);
  assert.deepEqual(run('x = union({{[1]}, {{1, 2}}}) == {[1], {1, 2}}'), [true]);
});

test('type errors strict, undefined otherwise, operand 1 checked first', () => {
  assert.deepEqual(run('x = input & {1}', { input: '[1]' }), []);
  assert.deepEqual(run('x = union(input)', { input: '[[1]]' }), []);
  for (const [q, input, msg] of [
    ['x = input & {1}', '[1]', 'and: operand 1 must be set but got array'],
    ['x = {1} & input', '"s"', 'and: operand 2 must be set but got string'],
    ['x = input | {1}', '{}', 'or: operand 1 must be set but got object'],
    ['x = {1} | input', 'null', 'or: operand 2 must be set but got null'],
    ['x = intersection(input)', '[1]', 'intersection: operand 1 must be set but got array'],
    ['x = union(input)', '"s"', 'union: operand 1 must be set but got string'],
    ['x = intersection(input)', '{"a": 1}', 'intersection: operand 1 must be set but got object'],
  ]) {
    assert.throws(() => run(q, { strict: true, input }), (e) => e.code === 'eval_type_error' && e.message === msg);
  }
  // A non-set element inside the set of sets, reached only via input data.
  assert.throws(
    () => run('x = union({input, {1}})', { strict: true, input: '2' }),
    (e) => e.code === 'eval_type_error' && e.message === 'union: operand 1 must be set of sets but got set containing number',
  );
});
