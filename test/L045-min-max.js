// L045-min-max: max, min. Expected outcomes are OPA v1.23.0's: the extreme element of an array or a
// set under the total order of values, undefined for an empty collection.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const rows = (query, opts = {}) => JSON.parse(rego({ query, ...opts }));
const value = (expr, opts) => rows(`x := ${expr}`, opts)[0]?.bindings?.x;
const raw = (expr, opts = {}) => rego({ query: `x := ${expr}`, ...opts });
const viaInput = (fn, x, strict = false) => raw(`${fn}(input.x)`, { input: JSON.stringify({ x }), strict });

function strictError(fn, x, message) {
  assert.throws(
    () => viaInput(fn, x, true),
    (err) => err.code === 'eval_type_error' && err.message === message,
  );
  assert.equal(viaInput(fn, x), '[]'); // not strict: the same error leaves the call undefined
}

test('arrays: the greatest and least elements, duplicates and order aside', () => {
  assert.equal(value('max([1, 2, 3, 4])'), 4);
  assert.equal(value('min([1, 2, 3, 4])'), 1);
  assert.equal(value('min([3, 2, 1, 4, 6, -7, 10])'), -7);
  assert.equal(value('max([3, 2, 1, 4, 6, -7, 10])'), 10);
  assert.equal(value('min([1, 2, 1, 3, 4])'), 1);
  assert.equal(value('max([5])'), 5);
  assert.equal(value('min([-5])'), -5);
  assert.equal(value('max(["a", "c", "b"])'), 'c');
  assert.equal(value('min(["a", "c", "b"])'), 'a');
  assert.equal(value('max([false, true])'), true);
  assert.equal(value('min([false, true])'), false);
});

test('sets, and the output-argument form', () => {
  assert.equal(value('max({1, 2, 3, 4})'), 4);
  assert.equal(value('min({1, 2, 3, 4})'), 1);
  assert.equal(value('max({1, 1, 2})'), 2);
  assert.equal(value('min({"b", "a"})'), 'a');
  assert.deepEqual(rows('max([1, 2, 3, 4], x)')[0].bindings, { x: 4 });
  assert.deepEqual(rows('min({1, 2, 3, 4}, x)')[0].bindings, { x: 1 });
  assert.equal(rows('max([1, 2, 3, 4], 3)').length, 0); // a bound output that differs does not hold
  assert.equal(rows('max([1, 2, 3, 4], 4)').length, 1);
});

test('mixed types follow the total order null < boolean < number < string < array < object < set', () => {
  const all = '[null, false, true, 1, "a", [1], {"a": 1}, {1}]';
  assert.equal(value(`min(${all})`), null);
  assert.deepEqual(value(`max(${all})`), [1]); // a set prints as its sorted array
  assert.equal(value('max([null, false])'), false);
  assert.equal(value('max([true, -100])'), -100);
  assert.equal(value('min([0, ""])'), 0);
  assert.deepEqual(value('max(["zzzz", []])'), []);
  assert.deepEqual(value('min([[999], {}])'), [999]);
  assert.deepEqual(value('max([{"z": 9}, set()])'), []);
  assert.deepEqual(value('min([{2}, {1, 2}])'), [1, 2]); // sets compare element by element, then size
  assert.deepEqual(value('max([{2}, {1, 2}])'), [2]);
});

test('composites compare element by element, then by length or size', () => {
  assert.deepEqual(value('max([[1, 2], [1, 3], [1]])'), [1, 3]);
  assert.deepEqual(value('min([[1, 2], [1, 3], [1]])'), [1]);
  assert.deepEqual(value('max([["a"], ["a", "b"]])'), ['a', 'b']);
  assert.deepEqual(value('min([{"a": 2}, {"a": 1}, {"b": 0}])'), { a: 1 });
  assert.deepEqual(value('max([{"a": 2}, {"a": 1}, {"b": 0}])'), { b: 0 });
  assert.deepEqual(value('min([{1: "a"}, {1: "b"}])'), { 1: 'a' });
});

test('strings compare by code point, as Go compares UTF-8 bytes', () => {
  assert.equal(value('max(input.x)', { input: JSON.stringify({ x: ['�', '\u{10000}'] }) }), '\u{10000}');
  assert.equal(value('min(input.x)', { input: JSON.stringify({ x: ['�', '\u{10000}'] }) }), '�');
  assert.equal(value('max(["ab", "a"])'), 'ab');
});

test('numbers compare by exact value, at any size or spelling', () => {
  assert.ok(raw('max([9007199254740993, 9007199254740992])').includes('"x":9007199254740993'));
  assert.ok(raw('min([-9007199254740993, -9007199254740992])').includes('"x":-9007199254740993'));
  assert.ok(raw('max([1e100, 2e100, 15e99])').includes('"x":2e100'));
  assert.ok(raw('min([1e100, 2e100, 15e99])').includes('"x":1e100'));
  assert.ok(raw('max([0.30000000000000004, 0.3])').includes('"x":0.30000000000000004'));
  assert.ok(raw('min([123456789012345678901234567890, 123456789012345678901234567891])')
    .includes('"x":123456789012345678901234567890'));
  assert.equal(value('max([-1.5, -2, 0])'), 0);
  assert.equal(value('min([-1.5, -2, 0])'), -2);
});

test('among equals the first element stands, keeping its spelling', () => {
  assert.ok(raw('max([1.0, 1])').includes('"x":1.0'));
  assert.ok(raw('max([1, 1.0])').includes('"x":1}'));
  assert.ok(raw('min([1.0, 1])').includes('"x":1.0'));
  assert.ok(raw('min([100.0, 1e2])').includes('"x":100.0'));
  assert.ok(raw('max([1e2, 100.0])').includes('"x":1e2'));
  assert.ok(raw('max([-0, 0])').includes('"x":-0'));
  assert.ok(raw('max([0, -0])').includes('"x":0}'));
  assert.ok(raw('min([-0, 0])').includes('"x":-0'));
  assert.ok(raw('max([[1.0], [1]])').includes('"x":[1.0]'));
  assert.ok(raw('min([{"a": 1.0}, {"a": 1}])').includes('"x":{"a":1.0}'));
});

test('an empty array or set is undefined, not an error, strict or not', () => {
  for (const expr of ['max([])', 'min([])', 'max(set())', 'min(set())']) {
    assert.equal(raw(expr), '[]', expr);
    assert.equal(raw(expr, { strict: true }), '[]', expr);
  }
  assert.equal(rows('max([], x)').length, 0);
  assert.equal(rows('not max([])').length, 1);
  assert.equal(rows('max([]) == 1').length, 0);
  const modules = ['package test\np := [max([])]\nq := {"a": min(set())}\nr := 1'];
  assert.deepEqual(rows('x := data.test', { modules })[0].bindings, { x: { r: 1 } });
});

test('a non-collection operand is the operand type error, in OPA\u2019s words', () => {
  strictError('max', 'a', 'max: operand 1 must be one of {array, set} but got string');
  strictError('min', {}, 'min: operand 1 must be one of {array, set} but got object');
  strictError('max', null, 'max: operand 1 must be one of {array, set} but got null');
  strictError('min', true, 'min: operand 1 must be one of {array, set} but got boolean');
  strictError('max', 1, 'max: operand 1 must be one of {array, set} but got number');
});

test('a statically wrong operand or arity is a compile type error', () => {
  for (const query of ['x := max(1)', 'x := min("a")', 'x := max({})', 'x := max()', 'x := max([1], 2, 3)']) {
    assert.throws(() => rego({ query }), (err) => err.code === 'rego_type_error', query);
  }
});

test('virtual documents: a partial set reduced by max and min', () => {
  const modules = ['package test\nq contains x if { data.a[_] = x }\np := max(data.test.q)\ns := min(data.test.q)'];
  const got = rows('x := data.test', { modules, data: '{"a":[1,2,3,4]}' })[0].bindings.x;
  assert.equal(got.p, 4);
  assert.equal(got.s, 1);
});
