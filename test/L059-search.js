// L059-search: contains, indexof, indexof_n, strings.count (DESIGN.md "Leaves"). Expected outcomes are
// OPA v1.23.0's: indices count code points, occurrences do not overlap, indexof and indexof_n refuse the
// empty search string, and strings.count counts the empty substring between every code point.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings?.x);

test('contains, empty substring included', () => {
  assert.deepEqual(bound('x := contains("fireplace", "repl")'), [true]);
  assert.deepEqual(bound('x := contains("abcdefgh", "ac")'), [false]);
  assert.deepEqual(bound('x := contains("abc", "")'), [true]);
  assert.deepEqual(bound('x := contains("", "")'), [true]);
  assert.deepEqual(bound('x := contains("", "a")'), [false]);
});

test('indexof is a code point index, -1 when absent', () => {
  assert.deepEqual(bound('x := indexof("abcdefgh", "cde")'), [2]);
  assert.deepEqual(bound('x := indexof("abcabcabcdefgh", "cde")'), [8]);
  assert.deepEqual(bound('x := indexof("abcdefgh", "xyz")'), [-1]);
  assert.deepEqual(bound('indexof("abcdefgh", "cde", x)'), [2]);
  assert.deepEqual(bound('x := indexof("μx", "x")'), [1]);
  assert.deepEqual(bound('x := indexof("🍧🍨🧁🍰🍮", "🍮")'), [4]);
  assert.deepEqual(bound('x := indexof("🍧🍨🧁🍰🍮", "🍧🍨🧁🍰🍮")'), [0]);
  assert.deepEqual(bound('x := indexof("μ", "μμ")'), [-1]);
});

test('indexof_n lists every non-overlapping occurrence', () => {
  assert.deepEqual(bound('x := indexof_n("dogcat", "cat")'), [[3]]);
  assert.deepEqual(bound('x := indexof_n("dogcatdogcat", "cat")'), [[3, 9]]);
  assert.deepEqual(bound('x := indexof_n("dogcat", "rabbit")'), [[]]);
  assert.deepEqual(bound('x := indexof_n("😇😀😇😀😇😀", "😀")'), [[1, 3, 5]]);
  assert.deepEqual(bound('x := indexof_n("aaaa", "aa")'), [[0, 2]]);
  assert.deepEqual(bound('x := indexof_n("", "a")'), [[]]);
});

test('strings.count, empty substring counted between code points', () => {
  assert.deepEqual(bound('x := strings.count("cheese", "e")'), [3]);
  assert.deepEqual(bound('x := strings.count("hello hello hello world", "hello")'), [3]);
  assert.deepEqual(bound('x := strings.count("dummy", "x")'), [0]);
  assert.deepEqual(bound('x := strings.count("dummy", "")'), [6]);
  assert.deepEqual(bound('x := strings.count("", "")'), [1]);
  assert.deepEqual(bound('x := strings.count("", "x")'), [0]);
  assert.deepEqual(bound('x := strings.count("11111", "11")'), [2]);
  assert.deepEqual(bound('x := strings.count("😀😀", "")'), [3]);
});

test('the empty search string errors strictly and is undefined otherwise', () => {
  const cases = [
    ['x := indexof("abc", "")', 'indexof: empty search character'],
    ['x := indexof("", "")', 'indexof: empty search character'],
    ['x := indexof_n("abc", "")', 'indexof_n: empty search character'],
    ['x := indexof_n("", "")', 'indexof_n: empty search character'],
  ];
  for (const [query, message] of cases) {
    assert.deepEqual(bound(query), []);
    assert.throws(() => rego({ query, strict: true }), {
      name: 'RegoError',
      code: 'eval_builtin_error',
      message,
    });
  }
});

test('a non-string operand errors strictly and is undefined otherwise', () => {
  const cases = [
    ['x := contains(input.n, "a")', 'contains: operand 1 must be string but got number'],
    ['x := indexof("abc", input.n)', 'indexof: operand 2 must be string but got number'],
    ['x := strings.count(input.n, "a")', 'strings.count: operand 1 must be string but got number'],
  ];
  for (const [query, message] of cases) {
    const input = '{"n":5}';
    assert.deepEqual(bound(query, { input }), []);
    assert.throws(() => rego({ query, input, strict: true }), {
      name: 'RegoError',
      code: 'eval_type_error',
      message,
    });
  }
});
