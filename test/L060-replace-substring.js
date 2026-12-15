// L060-replace-substring: replace, strings.replace_n, substring.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';
const run = (q, opts = {}) => JSON.parse(rego({ query: q, ...opts })).map((r) => r.bindings.x);

test('replace swaps every non-overlapping occurrence, left to right', () => {
  assert.deepEqual(run('x = replace("foo.bar.baz", ".", ",")'), ['foo,bar,baz']);
  assert.deepEqual(run('x = replace("aaaa", "aa", "b")'), ['bb']);
  assert.deepEqual(run('x = replace("aaa", "aa", "b")'), ['ba']);
  assert.deepEqual(run('x = replace("aa", "a", "ba")'), ['baba']);
  assert.deepEqual(run('x = replace("abc", "x", "_")'), ['abc']);
  assert.deepEqual(run('x = replace("", "hi", "bye")'), ['']);
  assert.deepEqual(run('x = replace("a/b/c", "/", "")'), ['abc']);
});

test('replace with an empty search string matches at every code point boundary', () => {
  assert.deepEqual(run('x = replace("abc", "", "-")'), ['-a-b-c-']);
  assert.deepEqual(run('x = replace("", "", "-")'), ['-']);
  assert.deepEqual(run('x = replace("a\u{1F600}b", "", "-")'), ['-a-\u{1F600}-b-']);
  assert.deepEqual(run('x = replace("héllo", "é", "e")'), ['hello']);
});

test('strings.replace_n tries patterns in key order, not longest first', () => {
  assert.deepEqual(run('x = strings.replace_n({"f": "x", "foo": "xxx"}, "foobar")'), ['xoobar']);
  assert.deepEqual(run('x = strings.replace_n({"a": "y", "aa": "x"}, "aa")'), ['yy']);
  assert.deepEqual(run('x = strings.replace_n({"info": "X", "anotherinfo": "Y"}, "anotherinfo")'), ['Y']);
  assert.deepEqual(run('x = strings.replace_n({"a": "b", "b": "a"}, "abba")'), ['baab']);
  assert.deepEqual(run('x = strings.replace_n({"ab": "b", "b": "Y"}, "baaabbbba")'), ['YaabYYYa']);
  assert.deepEqual(run('x = strings.replace_n({}, "abc")'), ['abc']);
  assert.deepEqual(run('x = strings.replace_n({"<": "&lt;", ">": "&gt;"}, "<b>")'), ['&lt;b&gt;']);
});

test('strings.replace_n with an empty pattern inserts at every position', () => {
  assert.deepEqual(run('x = strings.replace_n({"": "X"}, "ab")'), ['XaXbX']);
  assert.deepEqual(run('x = strings.replace_n({"": "X"}, "")'), ['X']);
  assert.deepEqual(run('x = strings.replace_n({"": "X", "a": "Y"}, "ab")'), ['XYXbX']);
  assert.deepEqual(run('x = strings.replace_n({"": "-", "é": "e"}, "aéb")'), ['-a-e-b-']);
  assert.deepEqual(run('x = strings.replace_n({"": "-"}, "\u{1F600}")'), ['-\u{1F600}-']);
  assert.deepEqual(run('x = strings.replace_n({"\u{1F600}": "smile"}, "a\u{1F600}b")'), ['asmileb']);
});

test('substring counts code points and clamps', () => {
  assert.deepEqual(run('x = substring("abcdefgh", 2, 3)'), ['cde']);
  assert.deepEqual(run('x = substring("åäö", 0, 2)'), ['åä']);
  assert.deepEqual(run('x = substring("a\u{1F600}b", 1, 1)'), ['\u{1F600}']);
  assert.deepEqual(run('x = substring("abcdefgh", 2, -1)'), ['cdefgh']);
  assert.deepEqual(run('x = substring("abcdefgh", 2, -5)'), ['cdefgh']);
  assert.deepEqual(run('x = substring("abcdefgh", 2, 0)'), ['']);
  assert.deepEqual(run('x = substring("abcdefgh", 2, 10000)'), ['cdefgh']);
  assert.deepEqual(run('x = substring("aaa", 3, -1)'), ['']);
  assert.deepEqual(run('x = substring("aaa", 4, 2)'), ['']);
  assert.deepEqual(run('x = substring("abc", 2.0, 1)'), ['c']);
  assert.deepEqual(run('x = substring("abc", 0, 1e2)'), ['abc']);
  assert.deepEqual(run('x = substring("abc", 1e30, 1)'), ['']);
  assert.deepEqual(run('x = substring("abc", 1, 1e30)'), ['bc']);
});

test('substring: fractional start or length is undefined, negative start is an error', () => {
  assert.deepEqual(run('x = substring("abc", 0, 1.5)'), []);
  assert.deepEqual(run('x = substring("abc", 0.5, 1)'), []);
  assert.deepEqual(run('x = substring("abc", -0.5, 1)'), []);
  assert.deepEqual(run('x = substring("abc", -1, -1)'), []);
  assert.throws(
    () => run('x = substring("abc", -1, -1)', { strict: true }),
    (e) => e.code === 'eval_builtin_error' && e.message === 'substring: negative offset',
  );
});

test('type errors strict, undefined otherwise, operands checked in order', () => {
  assert.deepEqual(run('x = replace(input, "a", "b")', { input: '1' }), []);
  for (const [q, opts, msg] of [
    ['x = replace(input, "a", "b")', { input: '1' }, 'replace: operand 1 must be string but got number'],
    ['x = replace("a", input, "b")', { input: 'true' }, 'replace: operand 2 must be string but got boolean'],
    ['x = replace("a", "b", input)', { input: '[]' }, 'replace: operand 3 must be string but got array'],
    ['x = strings.replace_n(input, "foo")', { input: '[1]' }, 'strings.replace_n: operand 1 must be object but got array'],
    ['x = strings.replace_n({"a": "b"}, input)', { input: '100' }, 'strings.replace_n: operand 2 must be string but got number'],
    ['x = strings.replace_n(input, "foo")', { input: '{"f": 100}' }, 'strings.replace_n: operand 1 non-string value found in pattern object'],
    ['x = substring(input, 0, 1)', { input: '1' }, 'substring: operand 1 must be string but got number'],
    ['x = substring("abc", input, 1)', { input: '"x"' }, 'substring: operand 2 must be number but got string'],
    ['x = substring("abc", 0, input)', { input: 'null' }, 'substring: operand 3 must be number but got null'],
  ]) {
    assert.throws(() => run(q, { strict: true, ...opts }), (e) => e.code === 'eval_type_error' && e.message === msg);
  }
  // The pattern object's contents are checked after both operands' types.
  assert.throws(
    () => run('x = strings.replace_n(data.p, input)', { strict: true, data: '{"p": {"f": 100}}', input: '100' }),
    (e) => e.code === 'eval_type_error' && e.message === 'strings.replace_n: operand 2 must be string but got number',
  );
});
