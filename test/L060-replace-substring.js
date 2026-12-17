// L060-replace-substring: replace, strings.replace_n, substring.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const evalX = (query, extra = {}) => JSON.parse(rego({ query, ...extra }))[0].bindings.x;

test('replace handles standard, overlapping, unicode, and empty search strings', () => {
  assert.equal(evalX('x := replace("a/b/c", "/", "_")'), 'a_b_c');
  assert.equal(evalX('x := replace("aaaa", "aa", "b")'), 'bb');
  assert.equal(evalX('x := replace("abc", "", "-")'), '-a-b-c-');
  assert.equal(evalX('x := replace("", "", "-")'), '-');
  assert.equal(evalX('x := replace("héllo", "é", "e")'), 'hello');
});

test('strings.replace_n follows key-order priority, single pass, and empty-key semantics', () => {
  assert.equal(evalX('x := strings.replace_n({"a": "y", "aa": "x"}, "aa")'), 'yy');
  assert.equal(evalX('x := strings.replace_n({"": "X", "a": "Y"}, "ab")'), 'XYXbX');
  assert.equal(evalX('x := strings.replace_n({"": "-", "é": "e"}, "aéb")'), '-a-e-b-');
  assert.equal(evalX('x := strings.replace_n({}, "abc")'), 'abc');
  assert.throws(
    () => rego({ query: 'x := strings.replace_n(input.p, "abc")', input: '{"p":{"a":1}}', strict: true }),
    (err) => err.code === 'eval_type_error' && err.message === 'strings.replace_n: operand 1 non-string value found in pattern object',
  );
});

test('substring slices by unicode code points, handles negative length, and rejects negative offset', () => {
  assert.equal(evalX('x := substring("abcdefgh", 2, 3)'), 'cde');
  assert.equal(evalX('x := substring("abcdefgh", 2, -1)'), 'cdefgh');
  assert.equal(evalX('x := substring("åäö🚀z", 1, 3)'), 'äö🚀');
  assert.equal(evalX('x := substring("abc", 10, 2)'), '');
  assert.throws(
    () => rego({ query: 'x := substring("abc", -1, 2)', strict: true }),
    (err) => err.code === 'eval_builtin_error' && err.message === 'substring: negative offset',
  );
});
