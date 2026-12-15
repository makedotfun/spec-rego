// L069-graph: `graph.reachable` and `graph.reachable_paths` tests matched against OPA v1.23.0.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

function evalGraph(query, opts = {}) {
  const rows = JSON.parse(rego({ query, ...opts }));
  return rows.length === 0 ? undefined : rows[0].expressions[0].value;
}

test('graph.reachable handles empty, cycles, components, arrays, and non-string keys', () => {
  assert.deepEqual(evalGraph('graph.reachable({}, {"a"})'), []);
  assert.deepEqual(evalGraph('graph.reachable({"a": ["b"]}, [])'), []);
  assert.deepEqual(evalGraph('graph.reachable({"a": ["b"]}, ["z"])'), []);
  assert.deepEqual(
    evalGraph('graph.reachable({"a": {"b"}, "b": {"c"}, "c": {"a"}}, {"a"})'),
    ['a', 'b', 'c'],
  );
  assert.deepEqual(
    evalGraph('graph.reachable({"a": {"b", "c"}, "b": {"d"}, "c": {"d"}, "d": set(), "e": {"f"}, "f": {"e"}, "x": {"x"}}, {"b", "e"})'),
    ['b', 'd', 'e', 'f'],
  );
  assert.deepEqual(
    evalGraph('graph.reachable({"a": ["b"], "b": ["c"], "c": ["a"]}, ["a"])'),
    ['a', 'b', 'c'],
  );
  assert.deepEqual(
    evalGraph('graph.reachable({"a": ["b"]}, ["a"])'),
    ['a'],
  );
  assert.deepEqual(
    evalGraph('graph.reachable({1: [2], 2: [[3, 4]], [3, 4]: []}, [1])'),
    [1, 2, [3, 4]],
  );
});

test('graph.reachable_paths handles cycles, self-loops, shared ancestors, and missing neighbors', () => {
  assert.deepEqual(evalGraph('graph.reachable_paths({}, {"a"})'), []);
  assert.deepEqual(
    evalGraph('graph.reachable_paths({"1": [], "2": ["1"], "3": ["2"], "4": ["3", "2"], "5": ["4"]}, ["5"])'),
    [['5', '4', '2', '1'], ['5', '4', '3', '2', '1']],
  );
  assert.deepEqual(
    evalGraph('graph.reachable_paths({"a": ["a"]}, ["a"])'),
    [['a', 'a']],
  );
  assert.deepEqual(
    evalGraph('graph.reachable_paths({"a": ["a", "b"], "b": ["a"]}, ["a"])'),
    [['a', 'a'], ['a', 'a', 'b'], ['a', 'b']],
  );
  assert.deepEqual(
    evalGraph('graph.reachable_paths({"a": ["b"], "b": ["c"], "c": ["a", "d"], "d": []}, ["a"])'),
    [['a', 'b', 'c'], ['a', 'b', 'c', 'd']],
  );
  assert.deepEqual(
    evalGraph('graph.reachable_paths({"a": ["b", "missing"], "b": []}, ["a"])'),
    [['a'], ['a', 'b']],
  );
  assert.deepEqual(
    evalGraph('graph.reachable_paths({"a": ["b", "c"], "b": ["c"], "c": ["b"]}, ["a"])'),
    [['a', 'b', 'c'], ['a', 'c', 'b']],
  );
  assert.deepEqual(
    evalGraph('graph.reachable_paths({"a": ["a"], "b": ["a"]}, ["b"])'),
    [['b', 'a']],
  );
  assert.deepEqual(
    evalGraph('graph.reachable_paths({1: [2], 2: [[3, 4]], [3, 4]: []}, [1])'),
    [[1, 2, [3, 4]]],
  );
});

test('graph builtins silently ignore non-collection neighbors and validate operands', () => {
  assert.deepEqual(
    evalGraph('graph.reachable(input.g, input.i)', { input: '{"g":{"a":null},"i":["a"]}', strict: true }),
    ['a'],
  );
  assert.deepEqual(
    evalGraph('graph.reachable_paths(input.g, input.i)', { input: '{"g":{"a":{"b":1}},"i":["a"]}', strict: true }),
    [['a']],
  );
  for (const fn of ['graph.reachable', 'graph.reachable_paths']) {
    assert.throws(
      () => evalGraph(`${fn}(input.g, input.i)`, { input: '{"g":1,"i":[1]}', strict: true }),
      (e) => e.code === 'eval_type_error' && e.message === `${fn}: operand 1 must be object but got number`,
    );
    assert.throws(
      () => evalGraph(`${fn}(input.g, input.i)`, { input: '{"g":{"a":[]},"i":"a"}', strict: true }),
      (e) => e.code === 'eval_type_error' && e.message === `${fn}: operand 2 must be {array, set} but got string`,
    );
    assert.equal(evalGraph(`${fn}(input.g, input.i)`, { input: '{"g":1,"i":[1]}', strict: false }), undefined);
  }
});
