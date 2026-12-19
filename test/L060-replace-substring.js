// L060-replace-substring: replace, strings.replace_n, substring (DESIGN.md "Leaves"). Expected
// outcomes are OPA v1.23.0's: replace_n tries patterns in key order at each position and never
// re-scans its output; substring counts code points.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings?.x);

test('replace is ReplaceAll, empty search included', () => {
  assert.deepEqual(bound('x := replace("foo.bar.baz", ".", ",")'), ['foo,bar,baz']);
  assert.deepEqual(bound('x := replace("aaaa", "aa", "b")'), ['bb']);
  assert.deepEqual(bound('x := replace("abc", "", "-")'), ['-a-b-c-']);
  assert.deepEqual(bound('x := replace("", "", "-")'), ['-']);
  assert.deepEqual(bound('x := replace("abc", "x", "_")'), ['abc']);
});

test('strings.replace_n: key order wins, output is not re-scanned', () => {
  assert.deepEqual(bound('x := strings.replace_n({"f": "x", "foo": "xxx"}, "foobar")'), ['xoobar']);
  assert.deepEqual(bound('x := strings.replace_n({"a": "b", "b": "a"}, "abba")'), ['baab']);
  assert.deepEqual(bound('x := strings.replace_n({"ab": "b", "b": "Y"}, "baaabbbba")'), ['YaabYYYa']);
  assert.deepEqual(bound('x := strings.replace_n({"": "X", "a": "Y"}, "ab")'), ['XYXbX']);
  assert.deepEqual(bound('x := strings.replace_n({"": "-"}, "aéb")'), ['-a-é-b-']);
  assert.deepEqual(bound('x := strings.replace_n({}, "abc")'), ['abc']);
  assert.deepEqual(bound('x := strings.replace_n({"<": "&lt;", ">": "&gt;"}, "This is <b>HTML</b>!")'),
    ['This is &lt;b&gt;HTML&lt;/b&gt;!']);
});

test('substring counts code points and clamps', () => {
  assert.deepEqual(bound('x := substring("abcdefgh", 2, 3)'), ['cde']);
  assert.deepEqual(bound('x := substring("åäö", 0, 2)'), ['åä']);
  assert.deepEqual(bound('x := substring("abcdefgh", 2, -1)'), ['cdefgh']);
  assert.deepEqual(bound('x := substring("abcdefgh", 2, 10000)'), ['cdefgh']);
  assert.deepEqual(bound('x := substring("aaa", 4, -1)'), ['']);
  assert.deepEqual(bound('x := substring("abc", 0, 1.5)'), []);
});

test('errors are strict-only, in OPA words', () => {
  const cases = [
    ['x := substring("aaa", -1, -1)', 'eval_builtin_error', 'substring: negative offset'],
    ['x := strings.replace_n(input.p, "foo")', 'eval_type_error',
      'strings.replace_n: operand 1 non-string value found in pattern object'],
    ['x := replace(input.n, "a", "b")', 'eval_type_error', 'replace: operand 1 must be string but got number'],
  ];
  for (const [query, code, message] of cases) {
    const input = '{"n":5,"p":{"a":2}}';
    assert.deepEqual(bound(query, { input }), []);
    assert.throws(() => rego({ query, input, strict: true }), { name: 'RegoError', code, message });
  }
});
