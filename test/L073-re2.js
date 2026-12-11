// L073-re2: Go's regexp syntax and leftmost-first matching, regex.match, regex.is_valid. The cases are
// the probed OPA v1.23.0 behaviours, written down so the leaf's contract is runnable without OPA.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileRegex } from '../src/builtins/re2.js';
import { rego } from '../src/index.js';

const match = (pat, txt) => compileRegex(pat).exec(txt, 0) !== null;
const exec = (pat, txt) => compileRegex(pat).exec(txt, 0);

const cases = [
  ['an anchored class matches', '^[a-z]+\\[[0-9]+\\]$', 'foo[1]', true],
  ['an empty anchored pattern matches empty', '^$', '', true],
  ['an empty pattern matches anywhere', '', 'x', true],
  ['an empty anchored pattern rejects text', '^$', 'something', false],
  ['a dot matches a non-ASCII rune', '.', 'é', true],
  ['a dot does not match a newline', '.', '\n', false],
  ['(?s) lets a dot match a newline', '(?s).', '\n', true],
  ['(?m) lets ^ match after a newline', '(?m)^b', 'a\nb', true],
  ['^ without (?m) is the text start', '^b', 'a\nb', false],
  ['(?m) lets $ match before a newline', '(?m)a$', 'a\nb', true],
  ['$ without (?m) is the text end', 'a$', 'a\nb', false],
  ['\\A is the text start', '\\Aa', 'a', true],
  ['\\z is the text end', 'a\\z', 'a\n', false],
  ['a word boundary needs a word edge', '\\bfoo\\b', 'a foo b', true],
  ['no boundary inside a word', '\\bfoo\\b', 'afoobar', false],
  ['\\w is ASCII', '\\w', 'é', false],
  ['\\d is ASCII', '\\d', 'é', false],
  ['a POSIX class is ASCII', '[[:alpha:]]', 'é', false],
  ['a POSIX class matches its ASCII letters', '[[:alpha:]]', 'a', true],
  ['a negated POSIX class', '[[:^alpha:]]', '1', true],
  ['\\p{Lu} matches a capital', '\\p{Lu}', 'É', true],
  ['\\p{Greek} matches a Greek letter', '\\p{Greek}', 'α', true],
  ['\\pL matches a letter', '\\pL', 'é', true],
  ['case folding matches the Kelvin sign', '(?i)K', 'K', true],
  ['case folding matches the capital sharp s', '(?i)ß', 'ẞ', true],
  ['folding applies inside a class', '(?i)[k]', 'K', true],
  ['folding applies to a negated class', '(?i)[^a]', 'A', false],
  ['a folded negated class still matches others', '(?i)[^a]', 'b', true],
  ['a folded \\p class', '(?i)\\p{Lu}', 'a', true],
  ['a greedy plus takes the most', 'a+', 'aaa', true],
  ['a lazy plus takes the least', 'a+?', 'aaa', true],
  ['an alternation prefers its first branch', 'foo|foobar', 'foobar', true],
  ['a counted repeat', 'a{2,3}', 'aaa', true],
  ['a counted repeat rejects too few', 'a{2,3}', 'a', false],
  ['a counted repeat rejects too many', 'a{3}', 'aaaa', true],
  ['{,2} is a literal', 'a{,2}', 'a{,2}', true],
  ['{ at the end is a literal', 'a{', 'a{', true],
  ['an unterminated { is a literal', 'a{1', 'a{1', true],
  ['a nested class bracket is a literal', '[a[b]]', 'b]', true],
  ['& is a literal, not an intersection', '[a&&b]', '&', true],
  ['a Perl class as a range start is a union', '[\\d-z]', '5', true],
  ['a Perl class as a range start keeps the dash literal', '[\\d-z]', '-', true],
  ['a range over a Perl class start does not span', '[\\d-z]', ':', false],
  ['an empty group matches empty', '()', '', true],
  ['a repeated assertion is valid', '^*', '', true],
  ['a repeated empty group is valid', '()*', '', true],
  ['a repeated group of a repeat is valid', '(a*)*', 'aaa', true],
  ['a quoted \\Q...\\E is literal', '\\Qa+b\\E', 'a+b', true],
  ['a quoted \\Q...\\E ignores the plus', '\\Qa+b\\E', 'aaab', false],
  ['an octal escape', '\\101', 'A', true],
  ['a hex escape', '\\x41', 'A', true],
  ['a braced hex escape', '\\x{41}', 'A', true],
  ['an escaped space is a literal space', '\\ ', ' ', true],
  ['a duplicate group name is valid', '(?P<n>a)(?P<n>b)', 'ab', true],
  ['(?U) makes a plus lazy', '(?U)a+', 'aaa', true],
  ['a lazy marker under (?U) makes a plus greedy', '(?U)a+?', 'aaa', true],
  ['a scoped flag applies only inside', '(?i:k)K', 'kk', false],
  ['a scoped flag does not leak out', '(?i:k)K', 'KK', true],
  ['a flag set applies to the rest', '(?i)kK', 'KK', true],
  ['a flag unset restores case', '(?i)k(?-i)K', 'kK', true],
  ['a named group matches', '(?P<word>[a-z]+)', 'abc', true],
  ['an angle named group matches', '(?<word>[a-z]+)', 'abc', true],
];

for (const [name, pat, txt, want] of cases) {
  test(name, () => {
    assert.equal(match(pat, txt), want);
  });
}

test('a greedy first group takes the most', () => {
  assert.deepEqual(exec('(a+)(a+)', 'aaa').groups, [[0, 3], [0, 2], [2, 3]]);
});

test('a lazy first group takes the least', () => {
  assert.deepEqual(exec('(a+?)(a+)', 'aaa').groups, [[0, 3], [0, 1], [1, 3]]);
});

test('an alternation prefers its first branch, then the longest second', () => {
  assert.deepEqual(exec('(a|ab)(c|bcd)', 'abcd').groups, [[0, 4], [0, 1], [1, 4]]);
});

test('a greedy star takes everything', () => {
  assert.deepEqual(exec('(a*)(a*)', 'aaa').groups, [[0, 3], [0, 3], [3, 3]]);
});

test('an unmatched group is null', () => {
  assert.deepEqual(exec('a(b)?', 'a').groups, [[0, 1], null]);
});

test('a lazy counted repeat takes the least', () => {
  assert.equal(exec('a{2,3}?', 'aaaa').end, 2);
});

test('a repeat after \\E applies to the last quoted rune', () => {
  assert.equal(exec('^\\Qab\\E+$', 'abb').end, 3);
  assert.equal(exec('^\\Qab\\E+$', 'abab'), null);
});

test('a match starts at the earliest position', () => {
  assert.deepEqual(exec('b', 'aab'), { start: 2, end: 3, groups: [[2, 3]] });
});

test('exec from an offset searches from there', () => {
  assert.deepEqual(compileRegex('a').exec('aa', 1), { start: 1, end: 2, groups: [[1, 2]] });
});

test('an astral rune is one code point', () => {
  assert.equal(match('.', '😀'), true);
  assert.equal(match('^.$', '😀'), true);
  assert.deepEqual(exec('.', '😀').groups, [[0, 2]]);
});

const invalid = [
  ['an unclosed group', '(', 'missing closing ): `(`'],
  ['an unclosed nested group', '(a(b', 'missing closing ): `(a(b`'],
  ['an unclosed class', '[a', 'missing closing ]: `[a`'],
  ['an unexpected close paren', 'a)', 'unexpected ): `a)`'],
  ['a nested repetition', 'a**', 'invalid nested repetition operator: `**`'],
  ['a nested repetition with a lazy marker', 'a*?*', 'invalid nested repetition operator: `*?*`'],
  ['a nested counted repetition', 'a{2,3}{4}', 'invalid nested repetition operator: `{2,3}{4}`'],
  ['a repeat with no argument', '*a', 'missing argument to repetition operator: `*`'],
  ['a counted repeat with no argument', '{2}', 'missing argument to repetition operator: `{2}`'],
  ['a repeat count over 1000', 'a{1001}', 'invalid repeat count: `{1001}`'],
  ['a repeat count with min over max', 'a{2,1}', 'invalid repeat count: `{2,1}`'],
  ['a bad character class range', '[z-a]', 'invalid character class range: `z-a`'],
  ['a class as a range end', '[a-\\d]', 'invalid character class range: `a-\\`'],
  ['an unknown POSIX class', '[[:foo:]]', 'invalid character class range: `[:foo:]`'],
  ['an unknown Unicode group', '\\p{Foo}', 'invalid character class range: `\\p{Foo}`'],
  ['an unknown single-letter Unicode group', '\\pX', 'invalid character class range: `\\pX`'],
  ['a trailing backslash', 'a\\', 'trailing backslash at end of expression: ``'],
  ['a backreference', '\\1', 'invalid escape sequence: `\\1`'],
  ['a lookahead', '(?=a)', 'invalid or unsupported Perl syntax: `(?=`'],
  ['a bad flag', '(?q)', 'invalid or unsupported Perl syntax: `(?q`'],
  ['an unterminated flag group', '(?i', 'invalid or unsupported Perl syntax: `(?i`'],
  ['an empty named capture', '(?P<>a)', 'invalid named capture: `(?P<>`'],
  ['an unterminated named capture', '(?P<n', 'invalid named capture: `(?P<n`'],
  ['a named capture with a dash', '(?P<a-b>x)', 'invalid named capture: `(?P<a-b`'],
  ['a hex escape over the range', '\\x{110000}', 'invalid escape sequence: `\\x{110000`'],
  ['an empty braced hex escape', '\\x{}', 'invalid escape sequence: `\\x{}`'],
  ['a bad hex escape', '\\xZ', 'invalid escape sequence: `\\xZ`'],
  ['an anchor in a class', '[\\A]', 'invalid escape sequence: `\\A`'],
];

for (const [name, pat, message] of invalid) {
  test(`invalid: ${name}`, () => {
    assert.throws(
      () => compileRegex(pat),
      (err) => err.name === 'RegoError' && err.code === 'eval_builtin_error' && err.message === `error parsing regexp: ${message}`,
    );
    assert.equal(matchValid(pat), false);
  });
}

function matchValid(pat) {
  try {
    compileRegex(pat);
    return true;
  } catch {
    return false;
  }
}

const regoCases = [
  {
    name: 'regex.match answers through rego()',
    args: { query: 'regex.match("^[a-z]+", "abc")' },
    want: '[{"expressions":[{"text":"regex.match(\\"^[a-z]+\\", \\"abc\\")","value":true}]}]',
  },
  {
    name: 'regex.match is false when it does not match',
    args: { query: 'regex.match("^[a-z]+$", "abc1")' },
    want: '[{"expressions":[{"text":"regex.match(\\"^[a-z]+$\\", \\"abc1\\")","value":false}]}]',
  },
  {
    name: 'regex.is_valid answers through rego()',
    args: { query: 'regex.is_valid(".+")' },
    want: '[{"expressions":[{"text":"regex.is_valid(\\".+\\")","value":true}]}]',
  },
  {
    name: 'regex.is_valid is false for a bad pattern',
    args: { query: 'regex.is_valid("++")' },
    want: '[{"expressions":[{"text":"regex.is_valid(\\"++\\")","value":false}]}]',
  },
];

for (const c of regoCases) {
  test(c.name, () => {
    assert.equal(rego(c.args), c.want);
  });
}

test('regex.match on a bad pattern is undefined (non-strict)', () => {
  assert.equal(rego({ query: 'regex.match("(", "x")' }), '[]');
});

test('regex.match on a bad pattern is an error (strict)', () => {
  assert.throws(
    () => rego({ query: 'regex.match("(", "x")', strict: true }),
    (err) =>
      err.name === 'RegoError' &&
      err.code === 'eval_builtin_error' &&
      err.message === 'regex.match: error parsing regexp: missing closing ): `(`',
  );
});

test('regex.match on a non-string operand is a type error', () => {
  assert.throws(
    () => rego({ query: 'regex.match("a", data.num)', data: '{"num": 1}', strict: true }),
    (err) => err.name === 'RegoError' && err.code === 'eval_type_error' && err.message === 'regex.match: operand 2 must be string but got number',
  );
});

test('regex.match on a literal non-string operand is a compile-time type error', () => {
  assert.throws(
    () => rego({ query: 'regex.match("a", 1)' }),
    (err) => err.name === 'RegoError' && err.code === 'rego_type_error' && err.message === 'regex.match: invalid argument(s)',
  );
});

test('regex.is_valid on a non-string operand is false', () => {
  assert.equal(rego({ query: 'x := regex.is_valid(data.num)', data: '{"num": 10}' }), '[{"bindings":{"x":false},"expressions":[{"text":"x := regex.is_valid(data.num)","value":true}]}]');
});
