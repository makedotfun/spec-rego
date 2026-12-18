// L043-count: `count` over arrays, objects, sets and strings (DESIGN.md "Leaves"). Expected outcomes are
// OPA v1.23.0's: a string counts runes (code points), and a wrong-typed operand is an eval_type_error the
// evaluator sets aside unless strict.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (query, extra = {}) => {
  const rows = JSON.parse(rego({ query, ...extra }));
  assert.equal(rows.length, 1);
  return rows[0].bindings.x;
};

test('counts elements, keys and set members', () => {
  assert.equal(bound('x := count([])'), 0);
  assert.equal(bound('x := count([1, [2, 3], "a", null])'), 4);
  assert.equal(bound('x := count({})'), 0);
  assert.equal(bound('x := count({"a": 1, 1: 2, [1]: 3, {1}: 4})'), 4);
  assert.equal(bound('x := count(set())'), 0);
  assert.equal(bound('x := count({1, 2, 2, 1.0, "a"})'), 3);
  assert.equal(bound('x := count(input)', { input: '{"a":[1,2],"b":{"c":1}}' }), 2);
  assert.equal(bound('count([1, 2, 3], x)'), 3);
});

test('a string counts code points, not bytes or UTF-16 units', () => {
  assert.equal(bound('x := count("")'), 0);
  assert.equal(bound('x := count("abcde")'), 5);
  assert.equal(bound('x := count("åäö")'), 3);
  assert.equal(bound('x := count("😀")'), 1);
  assert.equal(bound('x := count("😀a")'), 2);
  assert.equal(bound('x := count("日本語")'), 3);
  assert.equal(bound('x := count("héllo")'), 5);
  // A combining mark is its own code point, and so is each member of a ZWJ sequence.
  assert.equal(bound('x := count("e\\u0301")'), 2);
  assert.equal(bound('x := count("👨‍👩‍👧")'), 5);
  assert.equal(bound('x := count(input)', { input: '"\\ud83d\\ude00x"' }), 2);
});

test('a wrong-typed operand is undefined, or strict, the eval_type_error', () => {
  for (const [input, type] of [['5', 'number'], ['true', 'boolean'], ['null', 'null']]) {
    assert.equal(rego({ query: 'x := count(input)', input }), '[]');
    assert.throws(
      () => rego({ query: 'x := count(input)', input, strict: true }),
      (err) => {
        assert.deepEqual(
          [err.name, err.code, err.message],
          ['RegoError', 'eval_type_error', `count: operand 1 must be one of {array, object, set, string} but got ${type}`],
        );
        return true;
      },
    );
  }
});

test('count is shallow, deduplicates equal keys, and composes in expressions', () => {
  // Nested collections contribute one element each: count never recurses.
  assert.equal(bound('x := count([[1, 2], [3], []])'), 3);
  assert.equal(bound('x := count({"a": [1, 2, 3], "b": {"c": 1, "d": 2}})'), 2);
  // Equal keys are one key, however spelled: 1 and 1.0, and a repeated array key.
  assert.equal(bound('x := count({1: "a", 1.0: "b"})'), 1);
  assert.equal(bound('x := count({[1, 2]: "a", [1, 2]: "b", {1, 2}: "c"})'), 2);
  // A flag is two regional-indicator code points; a NUL is an ordinary code point.
  assert.equal(bound('x := count("🇮🇩")'), 2);
  assert.equal(bound('x := count("a\\u0000b")'), 3);
  assert.equal(bound('x := count([1, 2]) + count("abc")'), 5);
});
