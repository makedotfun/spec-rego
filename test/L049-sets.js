// L049-sets: `&`, `|`, intersection, union (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's:
// the examples of examples/L049-sets.json, and the operand errors of topdown/binary.go and
// topdown/sets.go, where every operand (an inner element of intersection/union included) is checked
// with builtins.SetOperand and reports `<name>: operand <pos> must be set but got <type>`.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, extra = {}) => rego({ query, ...extra });
const value = (query, extra) => JSON.parse(run(query, extra))[0].expressions[0].value;

test('and is the intersection of two sets, or their union', () => {
  assert.deepEqual(value('{1, 2, 3} & {2, 3, 4}'), [2, 3]);
  assert.deepEqual(value('{1, 2} | {2, 3}'), [1, 2, 3]);
  assert.deepEqual(value('set() & {1}'), []);
  assert.deepEqual(value('{1} & set()'), []);
  assert.deepEqual(value('set() | {1}'), [1]);
  assert.deepEqual(value('{1} | set()'), [1]);
  assert.deepEqual(value('{"a", [1], {"k": 1}, {2}} & {{"k": 1}, [1], "b"}'), [[1], { k: 1 }]);
  assert.deepEqual(value('and({1, 2}, {2}, x)'), true);
  assert.equal(run('and({1, 2}, {2}, x)'),
    '[{"bindings":{"x":[2]},"expressions":[{"text":"and({1, 2}, {2}, x)","value":true}]}]');
});

test('intersection and union fold a set of sets', () => {
  assert.deepEqual(value('intersection({{1, 2}, {2, 3}, {2, 4}})'), [2]);
  assert.deepEqual(value('intersection(set())'), []);
  assert.deepEqual(value('intersection({{1, 2, 3}})'), [1, 2, 3]);
  assert.deepEqual(value('intersection({{1, 2}, set()})'), []);
  assert.deepEqual(value('union({{1, 2}, {3}, set()})'), [1, 2, 3]);
  assert.deepEqual(value('union(set())'), []);
  assert.deepEqual(value('union({{"a"}, {"b", "a"}})'), ['a', 'b']);
  assert.equal(run('union({{1}}, x)'),
    '[{"bindings":{"x":[1]},"expressions":[{"text":"union({{1}}, x)","value":true}]}]');
});

test('the spelling of an equal value stands as OPA keeps it', () => {
  // Intersect walks the smaller set (the left on a tie); Union inserts the left set first.
  assert.equal(run('x := {1.0, 2} & {1, 2, 3}'),
    '[{"bindings":{"x":[1.0,2]},"expressions":[{"text":"x := {1.0, 2} & {1, 2, 3}","value":true}]}]');
  assert.equal(run('x := {1, 2, 3} & {1.0, 2}'),
    '[{"bindings":{"x":[1.0,2]},"expressions":[{"text":"x := {1, 2, 3} & {1.0, 2}","value":true}]}]');
  assert.equal(run('x := {1.0} | {1, 2}'),
    '[{"bindings":{"x":[1.0,2]},"expressions":[{"text":"x := {1.0} | {1, 2}","value":true}]}]');
  assert.equal(run('x := intersection({{1.0, 2}, {1, 2, 3}})'),
    '[{"bindings":{"x":[1.0,2]},"expressions":[{"text":"x := intersection({{1.0, 2}, {1, 2, 3}})","value":true}]}]');
});

test('a non-set operand is OPA\'s operand type error, strict or undefined', () => {
  const strictError = (query, extra, message) => {
    assert.throws(() => run(query, { ...extra, strict: true }), (err) => {
      assert.deepEqual([err.name, err.code, err.message], ['RegoError', 'eval_type_error', message]);
      return true;
    });
  };
  strictError('x := input & {1}', { input: '1' }, 'and: operand 1 must be set but got number');
  strictError('x := {1} | input', { input: '"a"' }, 'or: operand 2 must be set but got string');
  strictError('x := intersection(input)', { input: '[1]' },
    'intersection: operand 1 must be set but got array');
  strictError('x := intersection({input, {2}})', { input: '1' },
    'intersection: operand 1 must be set but got number');
  strictError('x := union({{1}, input})', { input: '[2]' }, 'union: operand 1 must be set but got array');
  assert.equal(run('x := input & {1}', { input: '1' }), '[]');
  assert.equal(run('x := union({{1}, input})', { input: '2' }), '[]');
});

test('set operations compose over nested and scalar elements', () => {
  assert.deepEqual(value('{true, false, null} & {false, null, 1}'), [null, false]);
  assert.deepEqual(value('union({{{1}, {2}}, {{2}, {3}}})'), [[1], [2], [3]]);
  assert.deepEqual(value('intersection({{true}, {true, false}})'), [true]);
  assert.deepEqual(value('intersection({{1, 2}, {2, 3}, {2}})'), [2]);
  assert.deepEqual(value('({1, 2, 3} & {2, 3, 4}) | {5}'), [2, 3, 5]);
  assert.deepEqual(value('{1, 1, 2} | {2, 2, 3}'), [1, 2, 3]);
});

test('disjoint, identical and empty inner sets fold as OPA folds them', () => {
  assert.deepEqual(value('{1, 2} & {3, 4}'), []);
  assert.deepEqual(value('union({{1, 2}, {1, 2}})'), [1, 2]);
  assert.deepEqual(value('intersection({{1, 2}, {1, 2}})'), [1, 2]);
  assert.deepEqual(value('union({set(), set()})'), []);
  assert.deepEqual(value('intersection({set(), {1}})'), []);
  assert.deepEqual(value('{{"a": 1}, {"b": 2}} | {{"b": 2}, {"c": 3}}'),
    [{ a: 1 }, { b: 2 }, { c: 3 }]);
});
