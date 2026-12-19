// L049-sets: `&`, `|`, intersection, union (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's; a set
// binding reads as its elements in order.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const value = (query, extra = {}) => JSON.parse(rego({ query, ...extra }))[0]?.bindings.x;

test('& and | are set intersection and union', () => {
  assert.deepEqual(value('x := {1, 2, 3} & {2, 4}'), [2]);
  assert.deepEqual(value('x := {1, 2} | {2, 3}'), [1, 2, 3]);
  assert.deepEqual(value('x := set() & {1}'), []);
  assert.deepEqual(value('x := set() | set()'), []);
  assert.deepEqual(value('x := {[1], {"a": 1}} & {[1], {2}}'), [[1]]);
});

test('intersection and union fold over a set of sets, empty giving empty', () => {
  assert.deepEqual(value('x := intersection(set())'), []);
  assert.deepEqual(value('x := union(set())'), []);
  assert.deepEqual(value('x := intersection({{1, 2, 3}, {2, 3}, {3, 4}})'), [3]);
  assert.deepEqual(value('x := union({{1, 2}, set(), {2, 3}})'), [1, 2, 3]);
  assert.deepEqual(value('x := intersection({{1, 2}})'), [1, 2]);
});

test('a kept element keeps the spelling of the side it came from', () => {
  assert.equal(rego({ query: 'x := {3.50} & {3.5}' }).includes('"x":[3.50]'), true);
  assert.equal(rego({ query: 'x := {3.5} & {3.50}' }).includes('"x":[3.5]'), true);
});

test('a non-set operand or element is an eval_type_error, undefined when not strict', () => {
  const strict = (query, input) => () => rego({ query, input, strict: true });
  const message = (query, input, want) => assert.throws(strict(query, input), (err) => {
    assert.deepEqual([err.name, err.code, err.message], ['RegoError', 'eval_type_error', want]);
    return true;
  });
  message('x := input & {1}', '[1]', 'and: operand 1 must be set but got array');
  message('x := {1} | input', '"s"', 'or: operand 2 must be set but got string');
  message('x := intersection(input)', 'null', 'intersection: operand 1 must be set but got null');
  message('x := union({input})', '2', 'union: operand 1 must be set but got number');
  assert.equal(rego({ query: 'x := intersection(input)', input: '[1]' }), '[]');
});
