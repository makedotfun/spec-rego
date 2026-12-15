// L046-sort: sort. Expected outcomes are OPA v1.23.0's: the elements of an array or a set
// as an array in the total order of values, duplicates kept.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const rows = (query, opts = {}) => JSON.parse(rego({ query, ...opts }));
const value = (expr, opts) => rows(`x := ${expr}`, opts)[0]?.bindings?.x;
const raw = (expr, opts = {}) => rego({ query: `x := ${expr}`, ...opts });
const viaInput = (x, strict = false) => raw('sort(input.x)', { input: JSON.stringify({ x }), strict });

test('arrays and sets sort into an array', () => {
  assert.deepEqual(value('sort([4, 3, 2, 1])'), [1, 2, 3, 4]);
  assert.deepEqual(value('sort({1, 2, 3, 4})'), [1, 2, 3, 4]);
  assert.deepEqual(value('sort([])'), []);
  assert.deepEqual(value('sort(set())'), []);
  assert.deepEqual(value('sort([1])'), [1]);
  assert.deepEqual(value('sort(["c", "a", "b"])'), ['a', 'b', 'c']);
  assert.deepEqual(rows('sort([4, 3, 2, 1], x)')[0].bindings, { x: [1, 2, 3, 4] });
  assert.equal(rows('sort([2, 1], [2, 1])').length, 0);
});

test('duplicates are kept, equal elements keep input order and spelling', () => {
  assert.deepEqual(value('sort([2, 1, 2, 1])'), [1, 1, 2, 2]);
  assert.ok(raw('sort([1.0, 1, 0])').includes('"x":[0,1.0,1]'));
  assert.ok(raw('sort([1, 1.0, 0])').includes('"x":[0,1,1.0]'));
  assert.ok(raw('sort([3.50, 3, 3.5])').includes('"x":[3,3.50,3.5]'));
});

test('mixed types follow the total order null < boolean < number < string < array < object < set', () => {
  assert.deepEqual(
    value('sort([{}, [], "a", 1, true, null, false])'),
    [null, false, true, 1, 'a', [], {}],
  );
  assert.deepEqual(value('sort([{1}, {"a": 1}])'), [{ a: 1 }, [1]]);
  assert.deepEqual(value('sort([[2], [1, 2], [1], []])'), [[], [1], [1, 2], [2]]);
  assert.deepEqual(value('sort([{"b": 0}, {"a": 2}, {"a": 1}])'), [{ a: 1 }, { a: 2 }, { b: 0 }]);
  assert.deepEqual(value('sort([{2}, {1, 2}, set()])'), [[], [1, 2], [2]]);
});

test('numbers sort by exact value, strings by code point', () => {
  assert.ok(raw('sort([9007199254740993, 9007199254740992])')
    .includes('"x":[9007199254740992,9007199254740993]'));
  assert.deepEqual(value('sort([3.5, 3, 3.25, -2.5, 3.50, 1e0, 0.5])'), [-2.5, 0.5, 1, 3, 3.25, 3.5, 3.5]);
  assert.deepEqual(
    value('sort(input.x)', { input: JSON.stringify({ x: ['\u{10000}', '�', 'a'] }) }),
    ['a', '�', '\u{10000}'],
  );
});

test('a non-collection operand is the operand type error, in OPA\u2019s words', () => {
  for (const [x, type] of [['a', 'string'], [{}, 'object'], [null, 'null'], [true, 'boolean'], [1, 'number']]) {
    assert.throws(
      () => viaInput(x, true),
      (err) => err.code === 'eval_type_error'
        && err.message === `sort: operand 1 must be one of {array, set} but got ${type}`,
      type,
    );
    assert.equal(viaInput(x), '[]', type);
  }
});

test('a statically wrong operand or arity is a compile type error', () => {
  for (const query of ['x := sort(1)', 'x := sort("a")', 'x := sort({})', 'x := sort()', 'x := sort([1], 2, 3)']) {
    assert.throws(() => rego({ query }), (err) => err.code === 'rego_type_error', query);
  }
});
