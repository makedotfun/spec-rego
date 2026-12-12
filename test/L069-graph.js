// L069-graph: graph.reachable and graph.reachable_paths (DESIGN.md "Leaves"). Expected outcomes are
// OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, input) => JSON.parse(rego({ query, input: JSON.stringify(input), strict: true }));
const value = (query, input) => run(query, input)[0].bindings.x;

test('reachable follows edges from the initial nodes', () => {
  const graph = { a: ['b', 'c'], b: ['d'], c: ['d'], d: [], e: ['f'], f: [] };
  assert.deepEqual(value('x := graph.reachable(input.graph, input.initial)',
    { graph, initial: ['a'] }), ['a', 'b', 'c', 'd']);
  assert.deepEqual(value('x := graph.reachable(input.graph, input.initial)',
    { graph, initial: ['b', 'e'] }), ['b', 'd', 'e', 'f']);
  assert.deepEqual(value('x := graph.reachable(input.graph, input.initial)',
    { graph: {}, initial: ['a'] }), []);
  assert.deepEqual(value('x := graph.reachable(input.graph, input.initial)',
    { graph: { a: null }, initial: ['a'] }), ['a']);
});

test('reachable_paths is the maximal paths', () => {
  const graph = { 1: [], 2: ['1'], 3: ['2'], 4: ['3', '2'], 5: ['4'] };
  assert.deepEqual(value('x := graph.reachable_paths(input.graph, input.initial)',
    { graph, initial: ['5'] }), [['5', '4', '2', '1'], ['5', '4', '3', '2', '1']]);
  assert.deepEqual(value('x := graph.reachable_paths(input.graph, input.initial)',
    { graph: {}, initial: ['a'] }), []);
  assert.deepEqual(value('x := graph.reachable_paths(input.graph, input.initial)',
    { graph: { a: null }, initial: ['a'] }), [['a']]);
  const cycle = { a: ['b'], b: ['a', 'c'], c: [] };
  assert.deepEqual(value('x := graph.reachable_paths(input.graph, input.initial)',
    { graph: cycle, initial: ['a'] }), [['a', 'b', 'c']]);
});

test('malformed operands are type errors', () => {
  for (const [query, input] of [
    ['x := graph.reachable(input.graph, input.initial)', { graph: 1, initial: [1] }],
    ['x := graph.reachable(input.graph, input.initial)', { graph: { a: [] }, initial: 'a' }],
    ['x := graph.reachable_paths(input.graph, input.initial)', { graph: 1, initial: [1] }],
  ]) {
    assert.throws(() => run(query, input), (err) => err.code === 'eval_type_error');
  }
});
