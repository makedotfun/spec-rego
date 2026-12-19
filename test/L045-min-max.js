import assert from 'node:assert/strict';
import test from 'node:test';
import { rego } from '../src/index.js';

const run = (query, extra = {}) => JSON.parse(rego({ modules: [], query, strict: false, ...extra }));

test('max and min over arrays and sets', () => {
  assert.equal(run('x := max([1, 2, 3])')[0].bindings.x, 3);
  assert.equal(run('x := min({3, 1, 2})')[0].bindings.x, 1);
  assert.equal(run('x := max(["a", 1, null, true])')[0].bindings.x, 'a');
  assert.equal(run('x := min(["a", 1, null, true])')[0].bindings.x, null);
});

test('empty collections are undefined', () => {
  assert.deepEqual(run('x := max([])'), []);
  assert.deepEqual(run('x := min(set())'), []);
});

test('wrong operand type is an eval_type_error in strict mode', () => {
  assert.throws(
    () => rego({ modules: [], query: 'x := max(input)', input: '1', strict: true }),
    (err) => err.code === 'eval_type_error'
      && err.message === 'max: operand 1 must be one of {array, set} but got number',
  );
});
