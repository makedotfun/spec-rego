// L069-graph: graph.reachable, graph.reachable_paths (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's:
// a vertex is in the graph only as a key, paths terminate before a nonexistent or repeated vertex, and a malformed
// adjacency value reads as no neighbours.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings?.x);
const reach = (graph, initial) => bound(`x := graph.reachable(${graph}, ${initial})`)[0];
const paths = (graph, initial) => bound(`x := graph.reachable_paths(${graph}, ${initial})`)[0];

test('reachable: components, cycles, sets and arrays mixed', () => {
  assert.deepEqual(reach('{}', '{"a"}'), []);
  assert.deepEqual(reach('{"a": {"b"}, "b": {"c"}, "c": {"a"}}', '{"a"}'), ['a', 'b', 'c']);
  assert.deepEqual(
    reach('{"a": {"b", "c"}, "b": {"d"}, "c": {"d"}, "d": set(), "e": {"f"}, "f": {"e"}, "x": {"x"}}', '{"b", "e"}'),
    ['b', 'd', 'e', 'f'],
  );
  assert.deepEqual(reach('{"a": ["b"], "b": ["c"], "c": ["a"]}', '["a"]'), ['a', 'b', 'c']);
  assert.deepEqual(reach('{"a": ["b", "b"], "b": []}', '["a", "a"]'), ['a', 'b']);
  assert.deepEqual(reach('{"a": set()}', 'set()'), []);
});

test('reachable: a vertex with no key is not reachable, however it is reached', () => {
  assert.deepEqual(reach('{"a": ["ghost"]}', '["a"]'), ['a']);
  assert.deepEqual(reach('{"a": []}', '["ghost", "a"]'), ['a']);
  assert.deepEqual(reach('{"a": ["b"], "c": ["d"], "d": []}', '["a"]'), ['a']);
});

test('reachable: vertices of any type, by value', () => {
  assert.deepEqual(reach('{[1, 2]: {[3]}, [3]: set(), "s": {1}}', '{[1, 2]}'), [[1, 2], [3]]);
  assert.deepEqual(reach('{1: {2.0}, 2: set()}', '[1]'), [1, 2]);
  assert.deepEqual(reach('{null: {true}, true: set()}', '[null]'), [null, true]);
});

test('reachable_paths: maximal paths, shared ancestors walked per path', () => {
  assert.deepEqual(paths('{}', '{"a"}'), []);
  assert.deepEqual(paths('{"a": []}', '["a"]'), [['a']]);
  assert.deepEqual(
    paths('{"1": [], "2": ["1"], "3": ["2"], "4": ["3", "2"], "5": ["4"]}', '["5"]'),
    [['5', '4', '2', '1'], ['5', '4', '3', '2', '1']],
  );
  assert.deepEqual(
    paths('{"a": {"b", "c"}, "b": {"d"}, "c": {"d"}, "d": set()}', '{"a"}'),
    [['a', 'b', 'd'], ['a', 'c', 'd']],
  );
  assert.deepEqual(paths('{"a": ["b"], "b": [], "c": []}', '["a", "c", "a"]'), [['a', 'b'], ['c']]);
});

test('reachable_paths: cycles and nonexistent neighbours terminate the path, excluded', () => {
  assert.deepEqual(paths('{"a": ["a"]}', '["a"]'), [['a']]);
  assert.deepEqual(paths('{"a": ["b"], "b": ["a"]}', '["a"]'), [['a', 'b']]);
  assert.deepEqual(paths('{"a": ["b", "c"], "b": ["a"], "c": []}', '["a"]'), [['a', 'b'], ['a', 'c']]);
  assert.deepEqual(paths('{"a": ["ghost"]}', '["a"]'), [['a']]);
  assert.deepEqual(paths('{"a": ["b", "ghost"], "b": []}', '["a"]'), [['a'], ['a', 'b']]);
  assert.deepEqual(paths('{"a": []}', '["ghost"]'), []);
});

test('malformed adjacency reads as no neighbours', () => {
  const input = '{"graph": {"a": null}, "initial": ["a"]}';
  assert.deepEqual(bound('x := graph.reachable(input.graph, input.initial)', { input }), [['a']]);
  assert.deepEqual(bound('x := graph.reachable_paths(input.graph, input.initial)', { input }), [[['a']]]);
  const odd = '{"graph": {"a": "b", "b": []}, "initial": ["a"]}';
  assert.deepEqual(bound('x := graph.reachable(input.graph, input.initial)', { input: odd }), [['a']]);
});

test('operand type errors, strict and not', () => {
  const badGraph = '{"graph": 1, "initial": [1]}';
  const badInitial = '{"graph": {"a": []}, "initial": "a"}';
  for (const name of ['graph.reachable', 'graph.reachable_paths']) {
    assert.throws(
      () => rego({ query: `x := ${name}(input.graph, input.initial)`, input: badGraph, strict: true }),
      (err) => err.code === 'eval_type_error' && err.message === `${name}: operand 1 must be object but got number`,
    );
    assert.throws(
      () => rego({ query: `x := ${name}(input.graph, input.initial)`, input: badInitial, strict: true }),
      (err) => err.code === 'eval_type_error'
        && err.message === `${name}: operand 2 must be one of {set, array} but got string`,
    );
    assert.deepEqual(bound(`x := ${name}(input.graph, input.initial)`, { input: badGraph }), []);
    assert.deepEqual(bound(`x := ${name}(input.graph, input.initial)`, { input: badInitial }), []);
  }
});
