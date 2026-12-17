// L043-count: count over arrays, objects, sets and strings (code points) (DESIGN.md "Leaves"). Expected
// outcomes are OPA v1.23.0's builtinCount: an array's length, an object's or set's entries, a string's rune
// count; any other operand is an eval_type_error that strict mode raises and non-strict leaves undefined.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

// The values of `p := <expr>` as a list (empty when p is undefined).
const value = (expr, opts = {}) => {
  const modules = [`package test\np := ${expr}`];
  return JSON.parse(rego({ modules, query: 'data.test.p = x', ...opts })).map((row) => row.bindings.x);
};
const query = (text, opts = {}) => JSON.parse(rego({ query: text, ...opts }));

test('arrays count their elements, duplicates included', () => {
  assert.deepEqual(value('count([])'), [0]);
  assert.deepEqual(value('count([1])'), [1]);
  assert.deepEqual(value('count([1, 1, 2])'), [3]);
  assert.deepEqual(value('count([[1], [1], {"a": [1, 2]}])'), [3]);
  assert.deepEqual(value('count(input)', { input: '[1, 2, 3, 4]' }), [4]);
  assert.deepEqual(value('count(data.a)', { data: '{"a": [1, 2, 3]}' }), [3]);
});

test('objects count their entries, whatever the keys', () => {
  assert.deepEqual(value('count({})'), [0]);
  assert.deepEqual(value('count({"a": 1, "b": 2})'), [2]);
  assert.deepEqual(value('count({"a": 1, 1: 2, [1]: 3, {1}: 4, null: 5, true: 6})'), [6]);
  // Equal keys are one entry, however they are written.
  assert.deepEqual(value('count({1: "a", 1.0: "b"})'), [1]);
  assert.deepEqual(value('count(input)', { input: '{"v1": "hello", "v2": "goodbye"}' }), [2]);
});

test('sets count their elements, equal elements once', () => {
  assert.deepEqual(value('count(set())'), [0]);
  assert.deepEqual(value('count({1, 2, 3})'), [3]);
  assert.deepEqual(value('count({1, 1.0, 2, "a"})'), [3]);
  assert.deepEqual(value('count({[1], [1], {1}, {1.0}})'), [2]);
});

test('strings count code points, never UTF-16 units or bytes', () => {
  assert.deepEqual(value('count("")'), [0]);
  assert.deepEqual(value('count("abcde")'), [5]);
  assert.deepEqual(value('count("åäö")'), [3]);
  assert.deepEqual(value('count("😀")'), [1]);
  assert.deepEqual(value('count("😀a")'), [2]);
  assert.deepEqual(value('count("日本語")'), [3]);
  assert.deepEqual(value('[count("😀"), count("😀a"), count("日本語"), count("héllo")]'), [[1, 2, 3, 5]]);
});

test('a code point is not a grapheme: combining marks, flags and ZWJ sequences count apart', () => {
  assert.deepEqual(value('count("é")'), [1]); // precomposed
  assert.deepEqual(value('count("e\\u0301")'), [2]); // e + combining acute
  assert.deepEqual(value('count("🇵🇰")'), [2]); // two regional indicators
  assert.deepEqual(value('count("👨‍👩‍👧")'), [5]); // three people, two zero-width joiners
  assert.deepEqual(value('count("a\\u0000b")'), [3]);
});

test('strings from JSON: a surrogate pair is one, a lone surrogate reads as U+FFFD', () => {
  assert.deepEqual(value('count(input)', { input: '"\\ud83d\\ude00"' }), [1]);
  assert.deepEqual(value('count(input)', { input: '"\\ud800x"' }), [2]);
  assert.deepEqual(value('count(input)', { input: '"åäö"' }), [3]);
});

test('the output-argument form binds, matches, or does not hold', () => {
  assert.deepEqual(query('count([1, 2, 3], x)').map((row) => row.bindings.x), [3]);
  assert.deepEqual(query('count("😀", x)').map((row) => row.bindings.x), [1]);
  assert.equal(query('count([1, 2, 3], 3)').length, 1);
  assert.deepEqual(query('count([1, 2, 3], 2)'), []);
  assert.deepEqual(query('x := count({1, 2})').map((row) => row.bindings.x), [2]);
  // A count of zero is a defined value: as a query expression it is captured, not false.
  assert.deepEqual(query('count([])').map((row) => row.expressions[0].value), [0]);
});

test('a bad operand is undefined when not strict, and the exact error when strict', () => {
  for (const [input, type] of [['null', 'null'], ['true', 'boolean'], ['false', 'boolean'], ['5', 'number'], ['1.5', 'number']]) {
    assert.deepEqual(value('count(input)', { input }), [], input);
    assert.throws(
      () => value('count(input)', { input, strict: true }),
      (err) => {
        assert.equal(err.code, 'eval_type_error');
        assert.equal(err.message, `count: operand 1 must be one of {array, object, set, string} but got ${type}`);
        return true;
      },
      input,
    );
  }
});

test('a bad operand in the output-argument form behaves the same', () => {
  assert.deepEqual(query('count(input, x)', { input: 'null' }), []);
  assert.throws(
    () => query('count(input, x)', { input: 'null', strict: true }),
    (err) => err.code === 'eval_type_error'
      && err.message === 'count: operand 1 must be one of {array, object, set, string} but got null',
  );
});

test('an undefined operand is undefined in both modes, never an error', () => {
  assert.deepEqual(value('count(input.foo)', { input: '{}' }), []);
  assert.deepEqual(value('count(input.foo)', { input: '{}', strict: true }), []);
  assert.deepEqual(value('count(input.foo)', { strict: true }), []);
});

test('count over a comprehension result', () => {
  const modules = ['package test\nxs := {"a", "b", "c"}\np := count({v | xs[v]})'];
  assert.deepEqual(
    JSON.parse(rego({ modules, query: 'data.test.p = x' })).map((row) => row.bindings.x),
    [3],
  );
});
