// L074-regex-find: regex.find_n, regex.find_all_string_submatch_n (DESIGN.md "Leaves").
// Expected outcomes are OPA v1.23.0's over Go's regexp: successive non-overlapping leftmost-first
// matches, n bounding how many (0 is [], negative is all, no match is []), capture groups with ""
// for an unmatched group, and Go's empty-match walk (an empty match is taken, the search advances
// one code point, an empty match at the previous match's end is passed over).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (expr, { input, strict } = {}) => {
  const modules = [`package test\np := ${expr}`];
  return JSON.parse(rego({ modules, query: 'data.test.p = x', input, strict })).map((row) => row.bindings.x);
};
const find = (pattern, text, n = -1) =>
  run(`regex.find_n(${JSON.stringify(pattern)}, ${JSON.stringify(text)}, ${n})`);
const sub = (pattern, text, n = -1) =>
  run(`regex.find_all_string_submatch_n(${JSON.stringify(pattern)}, ${JSON.stringify(text)}, ${n})`);
const fails = (expr, code, message, opts = {}) => {
  assert.throws(() => run(expr, { strict: true, ...opts }), (err) => {
    assert.equal(err.code, code);
    assert.equal(err.message, message);
    return true;
  });
};
const badPattern = (pattern, fragment) => {
  fails(`regex.find_n(${JSON.stringify(pattern)}, "x", -1)`, 'eval_builtin_error',
    `regex.find_n: error parsing regexp: ${fragment}`);
};

test('find_n finds successive non-overlapping matches, bounded by n', () => {
  assert.deepEqual(find('a.', 'paranormal'), [['ar', 'an', 'al']]);
  assert.deepEqual(find('a.', 'paranormal', 2), [['ar', 'an']]);
  assert.deepEqual(find('a.', 'paranormal', 0), [[]]);
  assert.deepEqual(find('a.', 'paranormal', -5), [['ar', 'an', 'al']]);
  assert.deepEqual(find('a.', 'paranormal', 100), [['ar', 'an', 'al']]);
  assert.deepEqual(find('bork', 'paranormal'), [[]]);
  assert.deepEqual(find('^a.', 'abacadaeaf'), [['ab']]);
  assert.deepEqual(find('.$', 'abacadaeaf'), [['f']]);
  assert.deepEqual(find('[abcdef]{2}', 'abacadaeaf'), [['ab', 'ac', 'ad', 'ae', 'af']]);
  assert.deepEqual(run('regex.find_n("a.", "aaaa", 1 + 1)'), [['aa', 'aa']]);
  assert.deepEqual(run('regex.find_n("a", "aaa", 2.0)'), [['a', 'a']]);
  assert.deepEqual(find('a', 'aaa', '1000000000000000000000000000000'), [['a', 'a', 'a']]);
});

test('find_all_string_submatch_n carries the capture groups, "" when unmatched', () => {
  assert.deepEqual(sub('a(x*)b', '-'), [[]]);
  assert.deepEqual(sub('a(x*)b', '-ab-'), [[['ab', '']]]);
  assert.deepEqual(sub('a(x*)b', '-axxb-'), [[['axxb', 'xx']]]);
  assert.deepEqual(sub('a(x*)b', '-ab-axb-'), [[['ab', ''], ['axb', 'x']]]);
  assert.deepEqual(sub('[^aouiye]([aouiye])([^aouiye])?', 'somestri'),
    [[['som', 'o', 'm'], ['ri', 'i', '']]]);
  assert.deepEqual(sub('[^aouiye]([aouiye])([^aouiye])?', 'somestri', 1), [[['som', 'o', 'm']]]);
  assert.deepEqual(sub('a(x*)b', '-ab-', 0), [[]]);
  assert.deepEqual(sub('(?P<word>[a-z]+)([0-9]*)', 'ab12 cd'), [[['ab12', 'ab', '12'], ['cd', 'cd', '']]]);
  assert.deepEqual(sub('(?<x>a)|(?<x>b)', 'ab'), [[['a', 'a', ''], ['b', '', 'b']]]);
  assert.deepEqual(sub('^.*$', 'a'.repeat(61) + 'bc'), [[['a'.repeat(61) + 'bc']]]);
});

test('the empty-match walk is Go\'s', () => {
  assert.deepEqual(find('', 'ab'), [['', '', '']]);
  assert.deepEqual(find('b*', 'ab'), [['', 'b']]);
  assert.deepEqual(find('a*', 'baaab'), [['', 'aaa', '']]);
  assert.deepEqual(find('a*', 'aaa'), [['aaa']]);
  assert.deepEqual(find('^.*$', 'abc'), [['abc']]);
  assert.deepEqual(find('$', 'ab'), [['']]);
  assert.deepEqual(find('x*', 'ab', 2), [['', '']]);
  assert.deepEqual(sub('a*', 'ba'), [[[''], ['a']]]);
});

test('anchors, dot and the m and s flags', () => {
  assert.deepEqual(find('.', 'a\nb'), [['a', 'b']]);
  assert.deepEqual(find('(?s).', 'a\nb'), [['a', '\n', 'b']]);
  assert.deepEqual(find('a(?s:.)b', 'a\nb axb'), [['a\nb', 'axb']]);
  assert.deepEqual(find('^b', 'a\nb'), [[]]);
  assert.deepEqual(find('(?m)^b', 'a\nb\nb'), [['b', 'b']]);
  assert.deepEqual(find('(?m)b$', 'b\nb'), [['b', 'b']]);
  assert.deepEqual(find('(?m:\\Ab)', 'a\nb'), [[]]);
  assert.deepEqual(find('\\Aab\\z', 'ab'), [['ab']]);
  assert.deepEqual(find('\\bab\\b', 'ab xab ab'), [['ab', 'ab']]);
  assert.deepEqual(find('\\B.', 'abc'), [['b', 'c']]);
});

test('the i and U flags scope as RE2 scopes them', () => {
  assert.deepEqual(find('(?i)ab', 'AB aB'), [['AB', 'aB']]);
  assert.deepEqual(find('(?i:a)b', 'Ab aB AB'), [['Ab']]);
  assert.deepEqual(find('a(?i)b(?-i)c', 'aBc abC abc'), [['aBc', 'abc']]);
  assert.deepEqual(find('(?i)a|b', 'AB'), [['A', 'B']]);
  assert.deepEqual(find('((?i)a)b', 'AB Ab'), [['Ab']]);
  assert.deepEqual(find('(?i)[a-z]+', 'Ab1'), [['Ab']]);
  assert.deepEqual(find('a+', 'aaa'), [['aaa']]);
  assert.deepEqual(find('a+?', 'aaa'), [['a', 'a', 'a']]);
  assert.deepEqual(find('(?U)a+', 'aaa'), [['a', 'a', 'a']]);
  assert.deepEqual(find('(?U)a+?', 'aaa'), [['aaa']]);
  assert.deepEqual(find('(?U:a+)a', 'aaa'), [['aa']]);
});

test('character classes, POSIX classes and Perl classes', () => {
  assert.deepEqual(find('[a-cx-z]+', 'abcxyz09'), [['abcxyz']]);
  assert.deepEqual(find('[^a-c]+', 'abcXYZ'), [['XYZ']]);
  assert.deepEqual(find('[]a]+', ']a]b'), [[']a]']]);
  assert.deepEqual(find('[-a]+', '-a-b'), [['-a-']]);
  assert.deepEqual(find('[a-]+', '-a-b'), [['-a-']]);
  assert.deepEqual(find('[[:alpha:]]+', 'ab1cd'), [['ab', 'cd']]);
  assert.deepEqual(find('[[:^alpha:]]+', 'ab1 cd'), [['1 ']]);
  assert.deepEqual(find('[a[:^digit:]]+', 'a1 b'), [['a', ' b']]);
  assert.deepEqual(find('[[:upper:][:digit:]]+', 'aB12c'), [['B12']]);
  assert.deepEqual(find('\\d+', 'ab12cd3'), [['12', '3']]);
  assert.deepEqual(find('\\D+', 'ab12cd'), [['ab', 'cd']]);
  assert.deepEqual(find('[\\d]+', 'ab12'), [['12']]);
  assert.deepEqual(find('[^\\d]+', 'ab12cd'), [['ab', 'cd']]);
  assert.deepEqual(find('\\w+', 'a_b c!'), [['a_b', 'c']]);
  assert.deepEqual(find('\\s+', 'a \t\n\v b'), [[' \t\n', ' ']]);
  assert.deepEqual(find('\\S+', 'a \t\v b'), [['a', '\v', 'b']]);
  assert.deepEqual(find('[\\b]', 'a\bb'), [['\b']]);
});

test('unicode classes and code points', () => {
  assert.deepEqual(find('\\p{Greek}+', 'abαβγd'), [['αβγ']]);
  assert.deepEqual(find('\\pL+', 'ab12αβ'), [['ab', 'αβ']]);
  assert.deepEqual(find('\\p{Lu}+', 'aBCd'), [['BC']]);
  assert.deepEqual(find('\\P{Lu}+', 'aBCd'), [['a', 'd']]);
  assert.deepEqual(find('[\\p{Han}]+', 'a漢字b'), [['漢字']]);
  assert.deepEqual(find('😀+', 'x😀😀y'), [['😀😀']]);
  assert.deepEqual(find('.', '😀x'), [['😀', 'x']]);
  assert.deepEqual(find('\\x{1F600}', '😀'), [['😀']]);
});

test('escapes, quoted text and counted repetition', () => {
  assert.deepEqual(find('\\Qa.b\\E', 'a.b axb'), [['a.b']]);
  assert.deepEqual(find('\\x41+', 'aAAb'), [['AA']]);
  assert.deepEqual(find('\\141+', 'aaa'), [['aaa']]);
  assert.deepEqual(find('\\a', 'a\x07b'), [['\x07']]);
  assert.deepEqual(find('a\\.b', 'a.b axb'), [['a.b']]);
  assert.deepEqual(find('x{2}', 'xxxx'), [['xx', 'xx']]);
  assert.deepEqual(find('x{2,}', 'xxxx'), [['xxxx']]);
  assert.deepEqual(find('x{2,3}', 'xxxx'), [['xxx']]);
  assert.deepEqual(find('x{,3}', 'x{,3}'), [['x{,3}']]);
  assert.deepEqual(find('a{0}', 'ba'), [['', '', '']]);
  assert.deepEqual(find('(ab|a)b', 'ab'), [['ab']]);
  assert.deepEqual(find('a|ab', 'ab'), [['a']]);
});

test('operand type errors, in operand order', () => {
  fails('regex.find_n(input.p, "a", -1)', 'eval_type_error',
    'regex.find_n: operand 1 must be string but got number', { input: '{"p":1}' });
  fails('regex.find_n("a", input.s, -1)', 'eval_type_error',
    'regex.find_n: operand 2 must be string but got boolean', { input: '{"s":true}' });
  fails('regex.find_n("a", "a", input.n)', 'eval_type_error',
    'regex.find_n: operand 3 must be integer number but got string', { input: '{"n":"x"}' });
  fails('regex.find_n("a", "aaa", 1.5)', 'eval_type_error',
    'regex.find_n: operand 3 must be integer number but got floating-point number');
  fails('regex.find_all_string_submatch_n("a", "a", input.n)', 'eval_type_error',
    'regex.find_all_string_submatch_n: operand 3 must be integer number but got null',
    { input: '{"n":null}' });
});

test('a malformed pattern is a builtin error in Go\'s words', () => {
  badPattern('[', 'missing closing ]: `[`');
  badPattern('[abc', 'missing closing ]: `[abc`');
  badPattern('(', 'missing closing ): `(`');
  badPattern('(a', 'missing closing ): `(a`');
  badPattern('a)', 'unexpected ): `a)`');
  badPattern('*a', 'missing argument to repetition operator: `*`');
  badPattern('a**', 'invalid nested repetition operator: `**`');
  badPattern('[z-a]', 'invalid character class range: `z-a`');
  badPattern('[[:foo:]]', 'invalid character class range: `[:foo:]`');
  badPattern('\\y', 'invalid escape sequence: `\\y`');
  badPattern('\\u0041', 'invalid escape sequence: `\\u`');
  badPattern('(?=a)', 'invalid or unsupported Perl syntax: `(?=`');
  badPattern('a{2,1}', 'invalid repeat count: `{2,1}`');
  badPattern('a{1001}', 'invalid repeat count: `{1001}`');
  badPattern('\\', 'trailing backslash at end of expression: ``');
  // The pattern is compiled before the count is honoured, and without strict errors the call is undefined.
  fails('regex.find_n("[", "x", 0)', 'eval_builtin_error',
    'regex.find_n: error parsing regexp: missing closing ]: `[`');
  assert.deepEqual(run('regex.find_n("[", "x", -1)'), []);
});
