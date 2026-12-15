// L073-re2: regex.match, regex.is_valid and compileRegex over Go's RE2 syntax. Expected outcomes are
// OPA v1.23.0's (Go's regexp): leftmost-first matching, $ at the end of the text, ASCII \b, \s without
// \v, the i/m/s/U/x flags scoped to the enclosing group, and Go's parse errors letter for letter.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';
import { compileRegex } from '../src/builtins/re2.js';

const matches = (pattern, text) => compileRegex(pattern).test(text);
const value = (query, opts = {}) => JSON.parse(rego({ query, ...opts }))[0]?.expressions[0].value;

test('regex.match and regex.is_valid through rego()', () => {
  assert.equal(value(String.raw`regex.match("^[a-z]+\\[[0-9]+\\]$", "foo[1]")`), true);
  assert.equal(value('regex.match("^$", "")'), true);
  assert.equal(value('regex.match("", "x")'), true);
  assert.equal(value('regex.match("^$", "something")'), false);
  assert.equal(value('regex.is_valid(".+")'), true);
  assert.equal(value('regex.is_valid("++")'), false);
  // A non-string operand is false, not an error; a bad pattern is undefined unless strict.
  assert.equal(value('regex.is_valid(input)', { input: '10' }), false);
  assert.equal(value('regex.is_valid(input)', { input: 'null' }), false);
  assert.equal(rego({ query: 'regex.match("$^[[[", "something")' }), '[]');
  assert.throws(() => rego({ query: 'regex.match("$^[[[", "something")', strict: true }), (err) => {
    assert.deepEqual([err.name, err.code, err.message], [
      'RegoError', 'eval_builtin_error',
      'regex.match: error parsing regexp: missing closing ]: `[[[`',
    ]);
    return true;
  });
  assert.throws(() => rego({ query: 'regex.match(input, "x")', input: '10', strict: true }), (err) => {
    assert.deepEqual([err.code, err.message],
      ['eval_type_error', 'regex.match: operand 1 must be string but got number']);
    return true;
  });
  assert.throws(() => rego({ query: 'regex.match("a", input)', input: 'true', strict: true }), (err) => {
    assert.deepEqual([err.code, err.message],
      ['eval_type_error', 'regex.match: operand 2 must be string but got boolean']);
    return true;
  });
});

test('anchors, dot and boundaries are Go\'s', () => {
  assert.equal(matches('a$', 'a\n'), false);
  assert.equal(matches('(?m)a$', 'a\nb'), true);
  assert.equal(matches('(?m)^b', 'a\nb'), true);
  assert.equal(matches('^b', 'a\nb'), false);
  assert.equal(matches(String.raw`\Aabc\z`, 'abc'), true);
  assert.equal(matches(String.raw`abc\z`, 'abc\n'), false);
  assert.equal(matches('^.$', '\n'), false);
  assert.equal(matches('(?s)^.$', '\n'), true);
  assert.equal(matches(String.raw`\bfoo\b`, 'a foo b'), true);
  assert.equal(matches(String.raw`\bfoo`, 'éfoo'), true);
  assert.equal(matches(String.raw`^\s$`, '\v'), false);
  assert.equal(matches(String.raw`^\s$`, '\f'), true);
  assert.equal(matches(String.raw`^\d\w\S$`, '1a!'), true);
});

test('flags scope to the enclosing group and across alternatives', () => {
  assert.equal(matches('(?i)^k$', '\u212a'), true);
  assert.equal(matches('a(?i)b|c', 'C'), true);
  assert.equal(matches('((?i)a)b', 'Ab'), true);
  assert.equal(matches('((?i)a)b', 'AB'), false);
  assert.equal(matches('(?i)(a(?-i)b|c)d', 'abD'), true);
  assert.equal(matches('(?i)(a(?-i)b|c)d', 'aBD'), false);
  assert.equal(matches('(?U)^a+$', 'aaa'), true);
  assert.equal(compileRegex('(?U)a+').exec('aaa')[0], 'a');
  assert.equal(compileRegex('(?U)a+?').exec('aaa')[0], 'aaa');
  assert.equal(matches('(?x)a b # a comment\n c', 'abc'), true);
  assert.equal(matches('(?x)[a b]', ' '), true);
  assert.equal(matches('(?x)a\\ b', 'a b'), true);
});

test('classes: POSIX, Perl, Unicode, nested and intersection', () => {
  assert.equal(matches('^[[:alpha:]][[:digit:]]$', 'a1'), true);
  assert.equal(matches('^[^[:^digit:]]$', '5'), true);
  assert.equal(matches('^[[:^alpha:]]$', '1'), true);
  assert.equal(matches(String.raw`^[\d&&[^5]]$`, '4'), true);
  assert.equal(matches(String.raw`^[\d&&[^5]]$`, '5'), false);
  assert.equal(matches('^[a-z&&[^c]]$', 'b'), true);
  assert.equal(matches('^[a-z&&[^c]]$', 'c'), false);
  assert.equal(matches('^[[a-z]&&[^c]&&[^d]]$', 'd'), false);
  assert.equal(matches('^[a[b]]$', 'b'), true);
  assert.equal(matches('^[[]$', '['), true);
  assert.equal(matches('^[]a]$', ']'), true);
  assert.equal(matches(String.raw`^\p{Greek}+$`, 'αβ'), true);
  assert.equal(matches(String.raw`^\pL$`, 'é'), true);
  assert.equal(matches(String.raw`^[\p{Lu}0-9]$`, 'A'), true);
  assert.equal(matches('(?i)[[:lower:]]', 'A'), true);
  assert.equal(matches(String.raw`[\b]`, '\b'), true);
});

test('escapes, quoted literals and counted repeats', () => {
  assert.equal(matches(String.raw`\101`, 'A'), true);
  assert.equal(matches(String.raw`\x{1F600}`, '\u{1F600}'), true);
  assert.equal(matches(String.raw`^\Qa+b\E$`, 'a+b'), true);
  assert.equal(matches('^a{2,3}$', 'aa'), true);
  assert.equal(matches('^a{2,3}$', 'aaaa'), false);
  assert.equal(matches('a{,5}', 'a{,5}'), true);
  assert.equal(matches('^*a', 'a'), true);
  assert.equal(matches('^(a*)*$', 'aaa'), true);
});

test('compileRegex exec: leftmost-first, groups, names and from', () => {
  assert.equal(compileRegex('a|ab').exec('ab')[0], 'a');
  assert.deepEqual([...compileRegex('(a+)(a*)').exec('aaa')], ['aaa', 'aaa', '']);
  const compiled = compileRegex('(?P<word>[a-z]+)-([0-9]+)');
  const found = compiled.exec('xx abc-123 yy', 3);
  assert.deepEqual([...found], ['abc-123', 'abc', '123']);
  assert.equal(found.index, 3);
  assert.deepEqual(found.groups, { word: 'abc' });
  assert.deepEqual(found.groupNames, ['word', null]);
  assert.equal(compiled.exec('nope'), null);
  assert.equal(compileRegex('^b').exec('ab', 1), null);
  assert.equal(compileRegex(String.raw`\bb`).exec('a b', 2).index, 2);
  assert.deepEqual(compileRegex('(?P<n>a)(?<n>b)').groupNames, ['n', 'n']);
});

test('malformed patterns are Go\'s errors', () => {
  const bad = [
    ['++', 'missing argument to repetition operator: `+`'],
    ['{2}', 'missing argument to repetition operator: `{2}`'],
    ['a**', 'invalid nested repetition operator: `**`'],
    ['a*+', 'invalid nested repetition operator: `*+`'],
    ['a{1001}', 'invalid repeat count: `{1001}`'],
    ['a{2,1}', 'invalid repeat count: `{2,1}`'],
    ['(a', 'missing closing ): `(a`'],
    ['a)', 'unexpected ): `)`'],
    ['[a', 'missing closing ]: `[a`'],
    ['[z-a]', 'invalid character class range: `z-a`'],
    ['[[:foo:]]', 'invalid character class range: `[:foo:]`'],
    [String.raw`\p{Foo}`, 'invalid character class range: `\\p{Foo}`'],
    [String.raw`\8`, 'invalid escape sequence: `\\8`'],
    [String.raw`\u0041`, 'invalid escape sequence: `\\u`'],
    [String.raw`\x{D800}`, 'invalid escape sequence: `\\x{D800}`'],
    ['\\', 'trailing backslash at end of expression: ``'],
    ['(?=a)', 'invalid or unsupported Perl syntax: `(?=`'],
    ['(?<=a)b', 'invalid or unsupported Perl syntax: `(?<=`'],
    ['(?q)', 'invalid or unsupported Perl syntax: `(?q`'],
    ['(?P<>a)', 'invalid named capture group: `(?P<>`'],
    ['(?P<a-b>a)', 'invalid named capture group: `(?P<a-b>`'],
  ];
  for (const [pattern, tail] of bad) {
    assert.throws(() => compileRegex(pattern), (err) => {
      assert.deepEqual([err.name, err.code, err.message],
        ['RegoError', 'eval_builtin_error', `error parsing regexp: ${tail}`]);
      return true;
    }, pattern);
    assert.equal(value(`regex.is_valid(${JSON.stringify(pattern)})`), false, pattern);
  }
});
