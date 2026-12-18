// L054-types: is_array, is_boolean, is_null, is_number, is_object, is_set, is_string, type_name
// (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (query) => JSON.parse(rego({ query })).map((row) => row.bindings?.x);

// One value of each of the seven types, in OPA's total order.
const VALUES = ['null', 'true', '42', '"s"', '[1]', '{"a": 1}', '{1, 2}'];
const NAMES = ['null', 'boolean', 'number', 'string', 'array', 'object', 'set'];

test('type_name names every type', () => {
  for (const [i, value] of VALUES.entries()) {
    assert.deepEqual(bound(`x := type_name(${value})`), [NAMES[i]], value);
  }
  assert.deepEqual(bound('x := type_name(set())'), ['set']);
  assert.deepEqual(bound('x := type_name({})'), ['object']);
  assert.deepEqual(bound('x := type_name([])'), ['array']);
  assert.deepEqual(bound('x := type_name("")'), ['string']);
  assert.deepEqual(bound('x := type_name(false)'), ['boolean']);
});

test('type_name of a number does not follow its spelling', () => {
  for (const value of ['0', '-0', '1.0', '1e2', '-42.5', '123456789012345678901234567890']) {
    assert.deepEqual(bound(`x := type_name(${value})`), ['number'], value);
  }
});

test('each is_* holds for its own type and no other', () => {
  const predicates = [
    'is_null', 'is_boolean', 'is_number', 'is_string', 'is_array', 'is_object', 'is_set',
  ];
  for (const [i, predicate] of predicates.entries()) {
    for (const [j, value] of VALUES.entries()) {
      assert.deepEqual(bound(`x := ${predicate}(${value})`), [i === j], `${predicate}(${value})`);
    }
  }
});

test('a set is not an object and an object is not a set', () => {
  assert.deepEqual(bound('x := is_object(set())'), [false]);
  assert.deepEqual(bound('x := is_set({})'), [false]);
  assert.deepEqual(bound('x := is_array({1, 2})'), [false]);
  assert.deepEqual(bound('x := is_set([1, 2])'), [false]);
});

test('false is a defined answer: the output form binds it, the bare form answers false', () => {
  assert.deepEqual(bound('is_number("x", x)'), [false]);
  assert.deepEqual(bound('is_string(1, x)'), [false]);
  assert.deepEqual(
    JSON.parse(rego({ query: 'is_number("x")' })),
    [{ expressions: [{ text: 'is_number("x")', value: false }] }],
  );
  assert.deepEqual(
    JSON.parse(rego({ query: 'is_number(1)' })),
    [{ expressions: [{ text: 'is_number(1)', value: true }] }],
  );
  assert.deepEqual(bound('x := [is_number(1), is_number("a")]'), [[true, false]]);
});

test('the predicates filter a mixed array', () => {
  const query = (predicate) => `x := [v | v := [1, "a", true, null, [2], {"k": 1}, {3}][_]; ${predicate}(v)]`;
  assert.deepEqual(bound(query('is_number')), [[1]]);
  assert.deepEqual(bound(query('is_string')), [['a']]);
  assert.deepEqual(bound(query('is_boolean')), [[true]]);
  assert.deepEqual(bound(query('is_null')), [[null]]);
  assert.deepEqual(bound(query('is_array')), [[[2]]]);
  assert.deepEqual(bound(query('is_object')), [[{ k: 1 }]]);
  assert.deepEqual(bound(query('is_set')), [[[3]]]);
});
