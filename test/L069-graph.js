// L069-graph edge-case tests matching OPA v1.23.0 semantics.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

function evalGraph(query, extra = {}) {
  const rows = JSON.parse(rego({ query, ...extra }));
  assert.equal(rows.length, 1);
  return rows[0].expressions[0].value;
}

test('graph.reachable handles cycles, missing vertices, non-collection edges, and sets', () => {
  const g = '{"a": ["b"], "b": ["c", "missing"], "c": ["a"], "d": null}';
  assert.deepEqual(evalGraph('graph.reachable(input, ["a"])', { input: g }), ['a', 'b', 'c']);
  assert.deepEqual(evalGraph('graph.reachable(input, {"d", "nope"})', { input: g }), ['d']);
  assert.deepEqual(evalGraph('graph.reachable(input, set())', { input: g }), []);
  assert.deepEqual(evalGraph('graph.reachable({1: {2}, 2: [3], 3: []}, {1})'), [1, 2, 3]);
});

test('graph.reachable_paths handles cycles, self-loops, missing nodes, and leaves', () => {
  assert.deepEqual(
    evalGraph('graph.reachable_paths({"a": ["b", "c"], "b": ["d"], "c": [], "d": ["a"]}, ["a"])'),
    [['a', 'b', 'd'], ['a', 'c']],
  );
  assert.deepEqual(evalGraph('graph.reachable_paths({"a": ["a"]}, ["a"])'), [['a', 'a']]);
  assert.deepEqual(evalGraph('graph.reachable_paths({"a": ["ghost"]}, ["a"])'), [['a']]);
  assert.deepEqual(evalGraph('graph.reachable_paths({"a": []}, ["a", "absent"])'), [['a']]);
});

test('graph builtins enforce exact OPA operand type error messages', () => {
  assert.equal(rego({ query: 'graph.reachable(input.g, ["a"])', input: '{"g": 1}', strict: false }), '[]');
  assert.throws(
    () => rego({ query: 'graph.reachable(input.g, ["a"])', input: '{"g": 1}', strict: true }),
    (err) => err.code === 'eval_type_error' && err.message === 'graph.reachable: operand 1 must be object but got number',
  );
  assert.throws(
    () => rego({ query: 'graph.reachable({}, input.i)', input: '{"i": "a"}', strict: true }),
    (err) => err.code === 'eval_type_error' && err.message === 'graph.reachable: operand 2 must be {array, set} but got string',
  );
  assert.throws(
    () => rego({ query: 'graph.reachable_paths({}, input.i)', input: '{"i": 9}', strict: true }),
    (err) => err.code === 'eval_type_error' && err.message === 'graph.reachable_paths: operand 2 must be {array, set} but got number',
  );
});
