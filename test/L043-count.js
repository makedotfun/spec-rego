// L043-count: count over arrays, objects, sets and strings (code points) (DESIGN.md "Leaves").
// Expected outcomes are OPA v1.23.0's: elements for a collection, runes for a string, and the
// eval_type_error below for any other operand (fatal only under strict builtin errors).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, opts = {}) => JSON.parse(rego({ modules: [], query, ...opts }));

test('count of collections and strings', () => {
  assert.deepEqual(run('count([1, 2, 3]) = x')[0].bindings, { x: 3 });
  assert.deepEqual(run('count({1, 2, 2}) = x')[0].bindings, { x: 2 });
  assert.deepEqual(run('count({"a": 1, "b": 2}) = x')[0].bindings, { x: 2 });
  assert.deepEqual(run('count("") = x')[0].bindings, { x: 0 });
  // Code points, not UTF-16 units: one astral character counts once.
  assert.deepEqual(run('count("😀a") = x')[0].bindings, { x: 2 });
  assert.deepEqual(run('count("日本語") = x')[0].bindings, { x: 3 });
});

test('count of a wrong operand', () => {
  // Not strict: the call is undefined, so the query has no row.
  // Through input, so the type checker cannot refuse the call before it runs.
  assert.deepEqual(run('count(input.v) = x', { input: '{"v": 5}' }), []);
  assert.deepEqual(run('count(input.v) = x', { input: '{"v": null}' }), []);
  assert.deepEqual(run('count(input.v) = x', { input: '{"v": true}' }), []);
  // Strict: OPA's eval_type_error, letter for letter.
  for (const [input, type] of [['{"v": 5}', 'number'], ['{"v": null}', 'null'], ['{"v": true}', 'boolean']]) {
    assert.throws(() => run('count(input.v) = x', { input, strict: true }), (err) => {
      assert.equal(err.code, 'eval_type_error');
      assert.equal(err.message, `count: operand 1 must be one of {array, object, set, string} but got ${type}`);
      return true;
    });
  }
});
