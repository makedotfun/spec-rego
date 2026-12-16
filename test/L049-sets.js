// L049-sets: `&`, `|`, intersection, union. Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (query, options = {}) =>
  JSON.parse(rego({ query, ...options })).map((row) => row.bindings?.x);

test('infix intersection and union', () => {
  assert.deepEqual(bound('x := {1, 2, 3} & {2, 3, 4}'), [[2, 3]]);
  assert.deepEqual(bound('x := {1, 2, 3} | {2, 3, 4}'), [[1, 2, 3, 4]]);
  assert.deepEqual(bound('x := set() & {1}'), [[]]);
  assert.deepEqual(bound('x := set() | set()'), [[]]);
  assert.deepEqual(bound('x := {1, 2} & {3, 4}'), [[]]);
  assert.deepEqual(bound('x := {"b", "a"} | {"c"}'), [['a', 'b', 'c']]);
});

test('elements compare by value, composites included', () => {
  assert.deepEqual(bound('x := {1, 2} & {1.0, 3}'), [[1]]);
  assert.deepEqual(bound('x := {[1, 2], {"a": 1}} & {{1, 2}, [1, 2]}'), [[[1, 2]]]);
  assert.deepEqual(bound('x := {{1}, {2}} | {{2}, {3}}'), [[[1], [2], [3]]]);
  assert.deepEqual(bound('x := {null, true, 1, "a"} & {true, "a", [1]}'), [[true, 'a']]);
});

test('intersection and union over a set of sets', () => {
  assert.deepEqual(bound('x := intersection(set())'), [[]]);
  assert.deepEqual(bound('x := union(set())'), [[]]);
  assert.deepEqual(bound('x := intersection({{1, 2, 3}, {2, 3}, {3, 4}})'), [[3]]);
  assert.deepEqual(bound('x := intersection({{1, 2}, set()})'), [[]]);
  assert.deepEqual(bound('x := intersection({{"a", "b"}})'), [['a', 'b']]);
  assert.deepEqual(bound('x := union({{1, 2}, {2, 3}, set()})'), [[1, 2, 3]]);
  assert.deepEqual(bound('x := union({{"b"}, {"a"}})'), [['a', 'b']]);
});

test('output argument form', () => {
  assert.deepEqual(bound('intersection({{1, 2}, {2}}, x)'), [[2]]);
  assert.deepEqual(bound('union({{1}, {2}}, x)'), [[1, 2]]);
});

test('values arriving through data', () => {
  const data = '{"a":[1,2,3]}';
  assert.deepEqual(bound('x := {v | v := data.a[_]} & {2, 4}', { data }), [[2]]);
});

test('wrong operand types are eval_type_error in strict mode, undefined otherwise', () => {
  // Operands arrive through input so the type checker cannot refuse them at compile time.
  const strict = (query, input) => () => rego({ query, input, strict: true });
  const isTypeError = (message) => (err) =>
    err.name === 'RegoError' && err.code === 'eval_type_error' && err.message === message;
  assert.throws(strict('x := input.a & {1}', '{"a":[1]}'),
    isTypeError('and: operand 1 must be set but got array'));
  assert.throws(strict('x := {1} | input.a', '{"a":"s"}'),
    isTypeError('or: operand 2 must be set but got string'));
  assert.throws(strict('x := intersection(input.a)', '{"a":[1]}'),
    isTypeError('intersection: operand 1 must be set but got array'));
  assert.throws(strict('x := union({input.a, 2})', '{"a":[1]}'),
    isTypeError('union: operand 1 must be set of sets but got set containing number'));
  assert.deepEqual(bound('x := input.a & {1}', { input: '{"a":[1]}' }), []);
  assert.deepEqual(bound('x := union({input.a, 2})', { input: '{"a":[1]}' }), []);
});
