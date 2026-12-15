// L043-count: count over arrays, objects, sets and strings (DESIGN.md "Leaves"). Expected outcomes are
// OPA v1.23.0's: elements, keys, set members, and for a string its runes (code points).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const value = (expr) => JSON.parse(rego({ query: `x := ${expr}` }))[0]?.bindings?.x;

test('count of an array is its number of elements, shallowly', () => {
  assert.equal(value('count([])'), 0);
  assert.equal(value('count([1])'), 1);
  assert.equal(value('count([1, 2, 3, 4])'), 4);
  assert.equal(value('count([1, 1, 1])'), 3); // duplicates in an array all stand
  assert.equal(value('count([[1, 2, 3], [4], "five", {"six": 6}, {7, 8}])'), 5);
  assert.equal(value('count([null, false, 0, ""])'), 4);
});

test('count of an object is its number of keys, whatever the keys are', () => {
  assert.equal(value('count({})'), 0);
  assert.equal(value('count({"a": 1})'), 1);
  assert.equal(value('count({"v1": "hello", "v2": "goodbye"})'), 2);
  assert.equal(value('count({"a": {"b": {"c": 1}}, "d": [1, 2, 3]})'), 2);
  assert.equal(value('count({[1, 2]: "a", {1}: "b", "c": 3, 4: "d", null: "e"})'), 5);
  assert.equal(value('count({"a": 1, "a": 2})'), 1); // of two equal keys the later value stands, once
});

test('count of a set is its number of members, duplicates already dropped', () => {
  assert.equal(value('count(set())'), 0);
  assert.equal(value('count({1})'), 1);
  assert.equal(value('count({1, 2, 3, 4})'), 4);
  assert.equal(value('count({1, 1, 2, [1], [1]})'), 3);
  assert.equal(value('count({{1, 2}, {2, 1}, {"a": 1}})'), 2);
  assert.equal(value('count({"a", "b", "c"})'), 3);
});

test('count of a string is its number of runes, not bytes or UTF-16 units', () => {
  assert.equal(value('count("")'), 0);
  assert.equal(value('count("abcde")'), 5);
  assert.equal(value('count("åäö")'), 3);
  assert.equal(value('count("日本語")'), 3);
  assert.equal(value('count("héllo")'), 5);
  assert.equal(value('count("😀")'), 1); // astral: one rune, two UTF-16 units, four bytes
  assert.equal(value('count("😀a")'), 2);
  assert.equal(value('count("a😀b🍮c")'), 5);
  assert.equal(value('count("e\\u0301")'), 2); // a combining mark is a rune of its own
  assert.equal(value('count("\\u00e9")'), 1); // the precomposed spelling is one
  assert.equal(value('count("🇵🇰")'), 2); // a flag is two regional indicators
  assert.equal(value('count("👨‍👩‍👧")'), 5); // ZWJ sequences count their code points, joiners included
  assert.equal(value('count("\\u0000\\u001f\\u007f")'), 3);
  assert.equal(value('count("\\ufffd")'), 1);
});

test('a lone surrogate counts as one rune, as Go decodes invalid UTF-8 to U+FFFD', () => {
  assert.equal(value('count("\\ud800")'), 1);
  assert.equal(value('count("\\udc00")'), 1);
  assert.equal(value('count("\\udc00\\ud800")'), 2); // reversed, neither pairs
  assert.equal(value('count("a\\ud800b\\udfff")'), 4);
  assert.equal(value('count("\\ud800\\udc00")'), 1); // a pair spells the one astral code point U+10000
  const fromInput = (s) => JSON.parse(rego({ query: 'x := count(input.s)', input: s }))[0]?.bindings?.x;
  assert.equal(fromInput('{"s":"\\ud800"}'), 1); // read from JSON as U+FFFD
  assert.equal(fromInput('{"s":"\\ud800\\udc00"}'), 1);
  assert.equal(fromInput('{"s":"😀😀"}'), 2);
});

test('count in its other call forms, and of values from input and data', () => {
  const rows = (query, extra = {}) => JSON.parse(rego({ query, ...extra }));
  assert.equal(rows('count([1, 2, 3], x)')[0].bindings.x, 3); // the output-argument form
  assert.equal(rows('count("abc", 3)').length, 1);
  assert.deepEqual(rows('count("abc", 2)'), []); // a mismatched output is undefined, not an error
  assert.equal(value('count([x | x := [1, 2, 3][_]])'), 3);
  assert.equal(rows('x := count(input.a)', { input: '{"a":[1,2,3,4]}' })[0].bindings.x, 4);
  assert.equal(rows('x := count(data.b)', { data: '{"b":{"v1":"hello","v2":"goodbye"}}' })[0].bindings.x, 2);
  assert.equal(rows('x := count(input.s)', { input: '{"s":""}' })[0].bindings.x, 0);
});

test('operand type errors, in OPA words, strict and not', () => {
  const cases = [
    ['{"a":null}', 'count: operand 1 must be one of {array, object, set, string} but got null'],
    ['{"a":5}', 'count: operand 1 must be one of {array, object, set, string} but got number'],
    ['{"a":true}', 'count: operand 1 must be one of {array, object, set, string} but got boolean'],
    ['{"a":false}', 'count: operand 1 must be one of {array, object, set, string} but got boolean'],
  ];
  for (const [input, message] of cases) {
    assert.throws(
      () => rego({ query: 'x := count(input.a)', input, strict: true }),
      (e) => e.code === 'eval_type_error' && e.message === message,
      message,
    );
    // Not strict, the call is simply undefined.
    assert.deepEqual(JSON.parse(rego({ query: 'x := count(input.a)', input })), [], message);
  }
});
