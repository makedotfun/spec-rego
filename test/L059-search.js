// L059-search: contains, indexof, indexof_n, strings.count (DESIGN.md "Leaves"). Expected outcomes are
// OPA v1.23.0's: indices count code points, indexof_n matches may overlap, strings.count matches never do, an empty needle is an error for
// indexof/indexof_n, holds for contains, and counts code points plus one for strings.count.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (expr, strict = true) => {
  const modules = [`package test\np := ${expr}`];
  return JSON.parse(rego({ modules, query: 'data.test.p = x', strict })).map((row) => row.bindings.x);
};
const fails = (expr, code, message) => {
  assert.throws(() => run(expr), (err) => {
    assert.equal(err.code, code);
    assert.equal(err.message, message);
    return true;
  });
};

test('contains', () => {
  assert.deepEqual(run('contains("fireplace", "repl")'), [true]);
  assert.deepEqual(run('contains("abcdefgh", "ac")'), [false]);
  assert.deepEqual(run('contains("abc", "")'), [true]);
  assert.deepEqual(run('contains("", "")'), [true]);
  assert.deepEqual(run('contains("", "x")'), [false]);
  assert.deepEqual(run('contains("😇😀", "😀")'), [true]);
});

test('indexof counts code points', () => {
  assert.deepEqual(run('indexof("abcdefgh", "cde")'), [2]);
  assert.deepEqual(run('indexof("abcdefgh", "xyz")'), [-1]);
  assert.deepEqual(run('indexof("μx", "x")'), [1]);
  assert.deepEqual(run('indexof("🍧🍨🧁🍰🍮", "🍮")'), [4]);
  assert.deepEqual(run('indexof("aaa", "aa")'), [0]);
  assert.deepEqual(run('indexof("", "x")'), [-1]);
});

test('indexof_n lists overlapping code point indices', () => {
  assert.deepEqual(run('indexof_n("dogcatdogcat", "cat")'), [[3, 9]]);
  assert.deepEqual(run('indexof_n("dogcat", "rabbit")'), [[]]);
  assert.deepEqual(run('indexof_n("😇😀😇😀😇😀", "😀")'), [[1, 3, 5]]);
  assert.deepEqual(run('indexof_n("aaa", "aa")'), [[0, 1]]);
  assert.deepEqual(run('indexof_n("aaaa", "aa")'), [[0, 1, 2]]);
});

test('strings.count counts non-overlapping matches', () => {
  assert.deepEqual(run('strings.count("cheese", "e")'), [3]);
  assert.deepEqual(run('strings.count("11111", "11")'), [2]);
  assert.deepEqual(run('strings.count("dummy", "x")'), [0]);
  assert.deepEqual(run('strings.count("dummy", "")'), [6]);
  assert.deepEqual(run('strings.count("", "")'), [1]);
  assert.deepEqual(run('strings.count("😇😀", "")'), [3]);
});

test('an empty needle is refused by indexof and indexof_n', () => {
  fails('indexof("abc", "")', 'eval_builtin_error', 'indexof: empty search character');
  fails('indexof("", "")', 'eval_builtin_error', 'indexof: empty search character');
  fails('indexof_n("abc", "")', 'eval_builtin_error', 'indexof_n: empty search character');
});

test('operand types are checked in order', () => {
  const dynamic = (expr, input) => () => {
    const modules = [`package test\np := ${expr}`];
    return rego({ modules, query: 'data.test.p = x', input, strict: true });
  };
  const check = (expr, input, message) => {
    assert.throws(dynamic(expr, input), (err) => {
      assert.equal(err.code, 'eval_type_error');
      assert.equal(err.message, message);
      return true;
    });
  };
  check('contains(input.a, "x")', '{"a":1}', 'contains: operand 1 must be string but got number');
  check('contains("x", input.a)', '{"a":[1]}', 'contains: operand 2 must be string but got array');
  check('indexof(input.a, input.b)', '{"a":null,"b":2}', 'indexof: operand 1 must be string but got null');
  check('strings.count("x", input.a)', '{"a":true}', 'strings.count: operand 2 must be string but got boolean');
});
