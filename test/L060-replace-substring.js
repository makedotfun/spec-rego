// L060-replace-substring: replace, strings.replace_n, substring (DESIGN.md "Leaves"). Expected outcomes are
// OPA v1.23.0's: Go's strings.ReplaceAll and strings.NewReplacer (the pattern object's entries in sorted key
// order are the replacer's priority order), and a substring counted in code points whose indices are OPA's
// IntOperand reading of a number.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

// The value of `p := <expr>`, as the list of x bindings of data.test.p = x ([] when p is undefined).
const run = (expr, { input, data, strict } = {}) => {
  const modules = [`package test\np := ${expr}`];
  return JSON.parse(rego({ modules, query: 'data.test.p = x', input, data, strict }))
    .map((row) => row.bindings.x);
};

// The strict error of `p := <expr>`: its code and message, letter for letter.
const fails = (expr, code, message, extra = {}) => {
  assert.throws(
    () => run(expr, { ...extra, strict: true }),
    (err) => err.code === code && err.message === message,
    expr,
  );
};

test('replace replaces every non-overlapping match, left to right, never re-scanning the replacement', () => {
  assert.deepEqual(run('replace("foo.bar.baz", ".", ",")'), ['foo,bar,baz']);
  assert.deepEqual(run('replace("foo...bar", "..", ",,")'), ['foo,,.bar']);
  assert.deepEqual(run('replace("aaaa", "aa", "b")'), ['bb']);
  assert.deepEqual(run('replace("aaa", "a", "aa")'), ['aaaaaa']);
  assert.deepEqual(run('replace("a/b/c", "/", "")'), ['abc']);
  assert.deepEqual(run('replace("abc", "x", "_")'), ['abc']);
  assert.deepEqual(run('replace("", "hi", "bye")'), ['']);
  assert.deepEqual(run('replace("héllo wörld", "ö", "o")'), ['héllo world']);
  assert.deepEqual(run('replace("a😀b😀c", "😀", ":)")'), ['a:)b:)c']);
});

test('replace with an empty search string inserts at every code-point boundary', () => {
  assert.deepEqual(run('replace("abc", "", "-")'), ['-a-b-c-']);
  assert.deepEqual(run('replace("", "", "-")'), ['-']);
  assert.deepEqual(run('replace("a😀b", "", "-")'), ['-a-😀-b-']);
  assert.deepEqual(run('replace("åäö", "", "")'), ['åäö']);
});

test('strings.replace_n tries patterns in sorted key order, simultaneously', () => {
  assert.deepEqual(run('strings.replace_n({"<": "&lt;", ">": "&gt;"}, "This is <b>HTML</b>!")'),
    ['This is &lt;b&gt;HTML&lt;/b&gt;!']);
  // Key order, not longest match and not insertion order: "a" sorts before "aa", "f" before "foo".
  assert.deepEqual(run('strings.replace_n({"aa": "x", "a": "y"}, "aa")'), ['yy']);
  assert.deepEqual(run('strings.replace_n({"foo": "xxx", "f": "x"}, "foobar")'), ['xoobar']);
  assert.deepEqual(run('strings.replace_n({"info": "X", "anotherinfo": "Y"}, "anotherinfo")'), ['Y']);
  assert.deepEqual(run('strings.replace_n({"a": "YY", "bba": "bX"}, "bbab")'), ['bXb']);
  // Replaced output is not re-scanned and replacements do not chain.
  assert.deepEqual(run('strings.replace_n({"ab": "b", "b": "Y"}, "baaabbbba")'), ['YaabYYYa']);
  assert.deepEqual(run('strings.replace_n({"a": "b", "b": "a"}, "abba")'), ['baab']);
  assert.deepEqual(run('strings.replace_n({"aab": "Y", "a": "", "b": ""}, "bbaab")'), ['']);
  assert.deepEqual(run('strings.replace_n({}, "abc")'), ['abc']);
  assert.deepEqual(run('strings.replace_n({"@": "x", "#": "y"}, "a/b/c")'), ['a/b/c']);
});

test('strings.replace_n with an empty pattern inserts at every boundary, matches still replacing', () => {
  assert.deepEqual(run('strings.replace_n({"": "X"}, "")'), ['X']);
  assert.deepEqual(run('strings.replace_n({"": "X"}, "ab")'), ['XaXbX']);
  assert.deepEqual(run('strings.replace_n({"": "X", "a": "Y"}, "ab")'), ['XYXbX']);
  assert.deepEqual(run('strings.replace_n({"": "-", "é": "e"}, "aéb")'), ['-a-e-b-']);
  assert.deepEqual(run('strings.replace_n({"": "-", "😀": ":)"}, "a😀b")'), ['-a-:)-b-']);
  assert.deepEqual(run('strings.replace_n({"": "X", "ab": "Y"}, "aab")'), ['XaXYX']);
});

test('substring counts code points and clamps to the end of the string', () => {
  assert.deepEqual(run('substring("abcdefgh", 2, 3)'), ['cde']);
  assert.deepEqual(run('substring("abcdefgh", 2, -1)'), ['cdefgh']);
  assert.deepEqual(run('substring("abcdefgh", 2, -7)'), ['cdefgh']);
  assert.deepEqual(run('substring("abcdefgh", 2, 10000)'), ['cdefgh']);
  assert.deepEqual(run('substring("abcdefgh", 0, 0)'), ['']);
  assert.deepEqual(run('substring("aaa", 3, -1)'), ['']);
  assert.deepEqual(run('substring("aaa", 4, 2)'), ['']);
  assert.deepEqual(run('substring("", 0, -1)'), ['']);
  assert.deepEqual(run('substring("åäö", 0, 2)'), ['åä']);
  assert.deepEqual(run('substring("a😀b😀c", 1, 3)'), ['😀b😀']);
  assert.deepEqual(run('substring("e\\u0301x", 0, 1)'), ['e']);
  assert.deepEqual(run('substring("abc", 0, 1 + 1)'), ['ab']);
});

test('substring indices are integer numbers in any spelling, read as OPA reads them', () => {
  assert.deepEqual(run('substring("abcdefgh", 2.0, 3.0)'), ['cde']);
  assert.deepEqual(run('substring("abcdefghij", 1e1, 1)'), ['']);
  assert.deepEqual(run('substring("abc", 9223372036854775807, 1)'), ['']);
  assert.deepEqual(run('substring("abc", 1, 9223372036854775807)'), ['bc']);
  // Out of int64 range, the float64 reading converts to the smallest int64: a huge length is the remainder,
  // a huge start a negative offset.
  assert.deepEqual(run('substring("abc", 1, 1e30)'), ['bc']);
  fails('substring("abc", 1e30, 1)', 'eval_builtin_error', 'substring: negative offset');
  fails('substring("abc", 0, 1.5)', 'eval_type_error',
    'substring: operand 3 must be integer number but got floating-point number');
  fails('substring("abc", 0.5, 1)', 'eval_type_error',
    'substring: operand 2 must be integer number but got floating-point number');
  assert.deepEqual(run('substring("abc", 0, 1.5)'), []);
});

test('a negative substring offset is the negative offset error, strict or undefined', () => {
  fails('substring("aaa", -1, -1)', 'eval_builtin_error', 'substring: negative offset');
  fails('substring("åäö", -1, 2)', 'eval_builtin_error', 'substring: negative offset');
  assert.deepEqual(run('substring("aaa", -1, -1)'), []);
});

test('a wrong operand type is refused in OPA words, in position order', () => {
  const input = '{"n": 1, "s": "x", "o": {"a": 1}}';
  fails('replace(input.n, "a", "b")', 'eval_type_error',
    'replace: operand 1 must be string but got number', { input });
  fails('replace("a", input.n, "b")', 'eval_type_error',
    'replace: operand 2 must be string but got number', { input });
  fails('replace("a", "b", input.n)', 'eval_type_error',
    'replace: operand 3 must be string but got number', { input });
  fails('strings.replace_n(input.s, "foo")', 'eval_type_error',
    'strings.replace_n: operand 1 must be object but got string', { input });
  fails('strings.replace_n({"foo": "baz"}, input.n)', 'eval_type_error',
    'strings.replace_n: operand 2 must be string but got number', { input });
  fails('substring(input.n, 0, 1)', 'eval_type_error',
    'substring: operand 1 must be string but got number', { input });
  fails('substring("abc", input.s, 1)', 'eval_type_error',
    'substring: operand 2 must be number but got string', { input });
  fails('substring("abc", 0, input.s)', 'eval_type_error',
    'substring: operand 3 must be number but got string', { input });
  assert.deepEqual(run('replace(input.n, "a", "b")', { input }), []);
});

test('a non-string key or value in the pattern object is refused in OPA words', () => {
  fails('strings.replace_n({k: "x" | k := input.k}, "foo")', 'eval_type_error',
    'strings.replace_n: operand 1 non-string key found in pattern object', { input: '{"k": 2}' });
  fails('strings.replace_n(data.pattern, "foo")', 'eval_type_error',
    'strings.replace_n: operand 1 non-string value found in pattern object',
    { data: '{"pattern": {"f": 100}}' });
  assert.deepEqual(run('strings.replace_n(data.pattern, "foo")', { data: '{"pattern": {"f": 100}}' }), []);
});

test('the output argument binds the result, and a mismatch does not hold', () => {
  const modules = ['package test\np := x if { replace("a/b", "/", "_", x) }'
    + '\nq := x if { strings.replace_n({"a": "b"}, "a", x) }'
    + '\nr := x if { substring("abc", 1, 1, x) }\ns := x if { substring("abc", 1, 1, "z"); x := 1 }'];
  const ask = (query) => JSON.parse(rego({ modules, query })).map((row) => row.bindings.x);
  assert.deepEqual(ask('data.test.p = x'), ['a_b']);
  assert.deepEqual(ask('data.test.q = x'), ['b']);
  assert.deepEqual(ask('data.test.r = x'), ['b']);
  assert.deepEqual(ask('data.test.s = x'), []);
});
