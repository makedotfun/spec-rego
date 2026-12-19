import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';
const bound = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings?.x);
test('graph.reachable and graph.reachable_paths', () => {
  assert.deepEqual(bound('x := sort(graph.reachable({"a": {"b"}, "b": {"c"}, "c": {"a"}}, {"a"}))'), [['a', 'b', 'c']]);
  assert.deepEqual(bound('x := graph.reachable({"a": set()}, {"z"})'), [[]]);
  assert.deepEqual(bound('x := graph.reachable(input.g, ["a"])', { input: '{"g": {"a": null}}' }), [['a']]);
  assert.deepEqual(bound('x := sort(graph.reachable({"a": ["b"], "b": []}, ["a", "z"]))'), [['a', 'b']]);
  assert.deepEqual(bound('x := graph.reachable_paths({"a": set()}, {"z"})'), [[]]);
  assert.deepEqual(bound('x := graph.reachable_paths(input.g, ["a"])', { input: '{"g": {"a": null}}' }), [[['a']]]);
  assert.deepEqual(bound('x := sort(graph.reachable_paths({"1": [], "2": ["1"], "3": ["2"], "4": ["3", "2"], "5": ["4"]}, ["5"]))'),
    [[['5', '4', '2', '1'], ['5', '4', '3', '2', '1']]]);
  assert.deepEqual(bound('x := graph.reachable_paths({"a": {"b"}, "b": {"a"}}, {"a"})'), [[['a', 'b']]]);
  // Nonexistent neighbours terminate the path at the current node, excluded themselves.
  assert.deepEqual(bound('x := graph.reachable_paths({"a": ["z"]}, {"a"})'), [[['a']]]);
  assert.deepEqual(bound('x := sort(graph.reachable_paths({"a": ["b", "z"], "b": []}, {"a"}))'),
    [[['a', 'b']]]);
  assert.deepEqual(bound('x := graph.reachable_paths({"a": ["a"]}, {"a"})'), [[['a']]]);
  assert.throws(() => rego({ query: 'x := graph.reachable(input.g, [1])', input: '{"g": 1}', strict: true }),
    { code: 'eval_type_error' });
  assert.throws(() => rego({ query: 'x := graph.reachable_paths({"a": []}, input.i)', input: '{"i": "a"}', strict: true }),
    { code: 'eval_type_error' });
});
