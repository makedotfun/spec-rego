// L060-replace-substring: `replace`, `strings.replace_n`, `substring` tests matched against OPA v1.23.0.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

function evalMod(mod, extra = {}) {
  const rows = JSON.parse(rego({ modules: [mod], query: 'data.t.p', ...extra }));
  return rows.length === 0 ? undefined : rows[0].expressions[0].value;
}

test('replace replaces literal substrings without overlap and handles empty search byte-wise', () => {
  assert.equal(evalMod('package t\np := replace("", "hi", "bye")'), '');
  assert.equal(evalMod('package t\np := replace("foo.bar.baz", ".", ",")'), 'foo,bar,baz');
  assert.equal(evalMod('package t\np := replace("foo...bar", "..", ",,")'), 'foo,,.bar');
  assert.equal(evalMod('package t\np := replace("aaaa", "aa", "b")'), 'bb');
  assert.equal(evalMod('package t\np := replace("a/b/c", "/", "$1")'), 'a$1b$1c');
  assert.equal(evalMod('package t\np := replace("héllo wörld", "ö", "o")'), 'héllo world');
  assert.equal(evalMod('package t\np := replace("abc", "", "-")'), '-a-b-c-');
  assert.equal(evalMod('package t\np := replace("", "", "-")'), '-');
  assert.equal(evalMod('package t\np := replace("a😀b", "", "-")'), '-a-\ufffd-\ufffd-\ufffd-\ufffd-b-');
  assert.throws(
    () => evalMod('package t\np := replace(input.s, "a", "b")', { input: '{"s":1}', strict: true }),
    (e) => e.code === 'eval_type_error' && e.message === 'replace: operand 1 must be string but got number',
  );
});

test('strings.replace_n follows OPA key-order single-pass and UTF-8 empty-key rules', () => {
  assert.equal(evalMod('package t\np := strings.replace_n({}, "abc")'), 'abc');
  assert.equal(evalMod('package t\np := strings.replace_n({"<": "&lt;", ">": "&gt;"}, "<b>!")'), '&lt;b&gt;!');
  assert.equal(evalMod('package t\np := strings.replace_n({"a": "b", "b": "a"}, "abba")'), 'baab');
  assert.equal(evalMod('package t\np := strings.replace_n({"a": "y", "aa": "x"}, "aa")'), 'yy');
  assert.equal(evalMod('package t\np := strings.replace_n({"info": "X", "anotherinfo": "Y"}, "anotherinfo")'), 'Y');
  assert.equal(evalMod('package t\np := strings.replace_n({"a": "YY", "bba": "bX"}, "bbab")'), 'bXb');
  assert.equal(evalMod('package t\np := strings.replace_n({"": "X"}, "")'), 'X');
  assert.equal(evalMod('package t\np := strings.replace_n({"": "X", "a": "Y"}, "ab")'), 'XYXbX');
  assert.equal(evalMod('package t\np := strings.replace_n({"": "-", "é": "e"}, "aéb")'), '-a-e-b-');
  assert.equal(evalMod('package t\np := strings.replace_n({"": "-", "😀": "S"}, "a😀b")'), '-a-S-b-');
  assert.equal(evalMod('package t\np := strings.replace_n({"": "X", "b": "Y"}, "aéb")'), 'XaX\ufffdX\ufffdXYX');
  assert.equal(evalMod('package t\np := strings.replace_n({"\uff00": "A", "😀": "B"}, "😀\uff00")'), 'BA');

  assert.throws(
    () => evalMod('package t\np := strings.replace_n({k: "x" | k := input.k}, "foo")', { input: '{"k":2}', strict: true }),
    (e) => e.code === 'eval_type_error' && e.message.includes('operand 1 non-string key found in pattern object'),
  );
  assert.throws(
    () => evalMod('package t\np := strings.replace_n({2: "x" | true}, "foo")', { strict: true }),
    (e) => e.code === 'rego_type_error',
  );
  assert.throws(
    () => evalMod('package t\np := strings.replace_n(input.p, input.s)', { input: '{"p":{"a":1},"s":"foo"}', strict: true }),
    (e) => e.code === 'eval_type_error' && e.message.includes('operand 1 non-string value found in pattern object'),
  );
  assert.throws(
    () => evalMod('package t\np := strings.replace_n(input.p, input.s)', { input: '{"p":{"a":1},"s":2}', strict: true }),
    (e) => e.code === 'eval_type_error' && e.message === 'strings.replace_n: operand 2 must be string but got number',
  );
  assert.equal(evalMod('package t\np := strings.replace_n(input.p, "foo")', { input: '{"p":{"a":1}}', strict: false }), undefined);
});

test('substring slices runes with negative length, int64 bounds, and OPA error messages', () => {
  assert.equal(evalMod('package t\np := substring("abcdefgh", 2, 3)'), 'cde');
  assert.equal(evalMod('package t\np := substring("aåäö", 2, -1)'), 'äö');
  assert.equal(evalMod('package t\np := substring("a😀b", 1, 1)'), '😀');
  assert.equal(evalMod('package t\np := substring("abcdef", 2, -5)'), 'cdef');
  assert.equal(evalMod('package t\np := substring("abcd", 1.0, 2.0)'), 'bc');
  assert.equal(evalMod('package t\np := substring("abc", 4, -1)'), '');
  assert.equal(evalMod('package t\np := substring("abc", 2, 0)'), '');
  assert.equal(evalMod('package t\np := substring("abc", 0, 9223372036854775807)'), 'abc');
  assert.equal(evalMod('package t\np := substring("abc", 0, -9223372036854775808)'), 'abc');
  assert.equal(evalMod('package t\np := substring("abc", 9223372036854775807, 1)'), '');
  assert.equal(evalMod('package t\np := substring("abc", -1, 1)', { strict: false }), undefined);
  assert.throws(
    () => evalMod('package t\np := substring("abc", -1, 1)', { strict: true }),
    (e) => e.code === 'eval_builtin_error' && e.message === 'substring: negative offset',
  );
  assert.throws(
    () => evalMod('package t\np := substring("abc", 1.5, 1)', { strict: true }),
    (e) => e.code === 'eval_type_error' && e.message.includes('operand 2 must be integer number but got floating-point number'),
  );
  assert.throws(
    () => evalMod('package t\np := substring("abc", 0, 9223372036854775808)', { strict: true }),
    (e) => e.code === 'eval_type_error' && e.message.includes('operand 3 must be integer number but got floating-point number'),
  );
});
