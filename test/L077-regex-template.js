// L077-regex-template: regex.template_match (DESIGN.md "Leaves").
// Text outside a delimiter pair is literal, each enclosed segment is a regular expression, and the whole
// value must match. The segment cases cover the RE2 spellings JavaScript does not share: POSIX classes,
// ASCII \d \s \w, (?P<name>...), the i/m/s/U/x flags, \Q...\E, \A and \z, and Go's error words.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (expr, { strict, input } = {}) => {
  const modules = [`package test\np := ${expr}`];
  return JSON.parse(rego({ modules, query: 'data.test.p = x', strict, input }))
    .map((row) => row.bindings.x);
};
const match = (template, value, open = '{', close = '}') =>
  run(`regex.template_match(${JSON.stringify(template)}, ${JSON.stringify(value)}, ` +
    `${JSON.stringify(open)}, ${JSON.stringify(close)})`);
const fails = (expr, code, message, opts = {}) => {
  assert.throws(() => run(expr, { strict: true, ...opts }), (err) => {
    assert.equal(err.code, code);
    assert.equal(err.message, message);
    return true;
  });
};
const badSegment = (segment, message) =>
  fails(`regex.template_match(${JSON.stringify(`<${segment}>`)}, "a", "<", ">")`,
    'eval_builtin_error', `regex.template_match: error parsing regexp: ${message}`);

test('the documented examples, and anchoring at both ends', () => {
  assert.deepEqual(match('urn:foo:{.*}', 'urn:foo:bar:baz'), [true]);
  assert.deepEqual(match('urn:foo:<.*>', 'urn:foo:bar:baz', '<', '>'), [true]);
  assert.deepEqual(match('urn:foo:{.*}', 'xurn:foo:bar'), [false]);
  assert.deepEqual(match('urn:foo:{[a-z]+}', 'urn:foo:bar:baz'), [false]);
  assert.deepEqual(match('urn:foo:{[a-z]+}', 'urn:foo:bar'), [true]);
  assert.deepEqual(match('{.*}', ''), [true]);
  assert.deepEqual(match('', ''), [true]);
  assert.deepEqual(match('', 'a'), [false]);
  assert.deepEqual(match('plain', 'plain'), [true]);
  assert.deepEqual(match('plain', 'plainx'), [false]);
});

test('text outside the delimiters is literal, not a pattern', () => {
  assert.deepEqual(match('a.c:{.*}', 'a.c:xyz'), [true]);
  assert.deepEqual(match('a.c:{.*}', 'abc:xyz'), [false]);
  assert.deepEqual(match('a+b*[x]:{\\d+}', 'a+b*[x]:42'), [true]);
  assert.deepEqual(match('a+b*[x]:{\\d+}', 'aaabx:42'), [false]);
  assert.deepEqual(match('cost ($5):{.*}', 'cost ($5):x'), [true]);
  assert.deepEqual(match('a|b:{.*}', 'a|b:x'), [true]);
  assert.deepEqual(match('a|b:{.*}', 'a:x'), [false]);
});

test('several segments, empty segments and alternation inside a segment', () => {
  assert.deepEqual(match('{[a-z]+}:{\\d+}', 'abc:123'), [true]);
  assert.deepEqual(match('{[a-z]+}:{\\d+}', 'abc:12a'), [false]);
  assert.deepEqual(match('a{}b', 'ab'), [true]);
  assert.deepEqual(match('a{}b', 'axb'), [false]);
  assert.deepEqual(match('x:{cat|dog}:y', 'x:dog:y'), [true]);
  assert.deepEqual(match('x:{cat|dog}:y', 'x:catdog:y'), [false]);
  assert.deepEqual(match('{a|ab}c', 'abc'), [true]);
  assert.deepEqual(match('{.*}{.*}', 'anything'), [true]);
});

test('delimiters: several characters, the same string, stray and unmatched', () => {
  assert.deepEqual(match('urn:<<.*>>:end', 'urn:xyz:end', '<<', '>>'), [true]);
  assert.deepEqual(match('urn:<<.*>>:end', 'urn:xyz:endx', '<<', '>>'), [false]);
  assert.deepEqual(match('a|.*|b.c', 'aXYZb.c', '|', '|'), [true]);
  assert.deepEqual(match('a|.*|b.c', 'aXYZbXc', '|', '|'), [false]);
  assert.deepEqual(match('a}b{.*}', 'a}bxyz'), [true]); // a stray closing delimiter is literal
  assert.deepEqual(match('a{.*', 'a{.*'), [true]); // no closing delimiter: the rest is literal
  assert.deepEqual(match('a{.*', 'axyz'), [false]);
  assert.deepEqual(match('{a{b}c}', 'a{bc}'), [true]); // a segment ends at the first closing delimiter
  assert.deepEqual(match('{{.*}}', '{xyz}'), [true]);
});

test('segment patterns: classes, POSIX classes and the Perl classes', () => {
  assert.deepEqual(match('{[a-cx-z]+}', 'abcxyz'), [true]);
  assert.deepEqual(match('{[^a-c]+}', 'xyz'), [true]);
  assert.deepEqual(match('{[^a-c]+}', 'xay'), [false]);
  assert.deepEqual(match('{[]a]+}', ']a]'), [true]);
  assert.deepEqual(match('{[a-]+}', 'a-a'), [true]);
  assert.deepEqual(match('{[[:alpha:]]+}', 'abcXYZ'), [true]);
  assert.deepEqual(match('{[[:alpha:]]+}', 'abc1'), [false]);
  assert.deepEqual(match('{[[:^digit:]]+}', 'abc'), [true]);
  assert.deepEqual(match('{[[:punct:]]+}', '!@#~'), [true]);
  assert.deepEqual(match('{\\d+}', '0123'), [true]);
  assert.deepEqual(match('{\\D+}', 'abc'), [true]);
  assert.deepEqual(match('{[\\D]+}', 'abc'), [true]);
  assert.deepEqual(match('{[^\\D]+}', '123'), [true]);
  assert.deepEqual(match('{\\w+}', 'a_1Z'), [true]);
  assert.deepEqual(match('{\\s}', '\t'), [true]);
  assert.deepEqual(match('{\\S+}', '\u00a0'), [true]); // Go's \s is ASCII only
  assert.deepEqual(match('<\\p{Lu}+>', 'ABC', '<', '>'), [true]);
  assert.deepEqual(match('<\\p{Greek}+>', 'αβγ', '<', '>'), [true]);
  assert.deepEqual(match('<\\P{L}+>', '123', '<', '>'), [true]);
});

test('segment patterns: groups, flags, anchors and quoting', () => {
  assert.deepEqual(match('{(?:ab)+}', 'ababab'), [true]);
  assert.deepEqual(match('{(?P<word>[a-z]+)}', 'abc'), [true]);
  assert.deepEqual(match('{(?<word>[a-z]+)}', 'abc'), [true]);
  assert.deepEqual(match('{(?i)AbC}', 'aBc'), [true]);
  assert.deepEqual(match('{(?i:a)b}', 'Ab'), [true]);
  assert.deepEqual(match('{(?i:a)b}', 'aB'), [false]);
  assert.deepEqual(match('{a(?i)b(?-i)c}', 'aBc'), [true]);
  assert.deepEqual(match('{a(?i)b(?-i)c}', 'abC'), [false]);
  assert.deepEqual(match('{(?s).*}', 'a\nb'), [true]);
  assert.deepEqual(match('{.*}', 'a\nb'), [false]);
  assert.deepEqual(match('{(?x)a b # comment\nc}', 'abc'), [true]);
  assert.deepEqual(match('{(?U)a+}', 'aaa'), [true]);
  assert.deepEqual(match('{\\Qa.c\\E}', 'a.c'), [true]);
  assert.deepEqual(match('{\\Qa.c\\E}', 'abc'), [false]);
  assert.deepEqual(match('{\\Aabc\\z}', 'abc'), [true]);
  assert.deepEqual(match('x{\\babc\\b}y', 'xabcy'), [false]);
  assert.deepEqual(match('x {\\babc\\b} y', 'x abc y'), [true]);
  assert.deepEqual(match('<(?m)^b$>', 'a\nb\nc', '<', '>'), [false]); // still anchored as a whole
  assert.deepEqual(match('<a\\n(?m:^b$)>', 'a\nb', '<', '>'), [true]);
  assert.deepEqual(match('<a{2,3}>', 'aaa', '<', '>'), [true]);
  assert.deepEqual(match('<a{2,3}>', 'a', '<', '>'), [false]);
  assert.deepEqual(match('<a{2,}>', 'aaaa', '<', '>'), [true]);
  assert.deepEqual(match('<a{x}>', 'a{x}', '<', '>'), [true]); // no repetition shape: a literal {
  assert.deepEqual(match('{\\x41\\101}', 'AA'), [true]);
  assert.deepEqual(match('{😀+}', '😀😀'), [true]);
  assert.deepEqual(match('{.}', '😀'), [true]);
});

test('operand types, in order, and empty delimiters', () => {
  fails('regex.template_match(input.v, "a", "{", "}")', 'eval_type_error',
    'regex.template_match: operand 1 must be string but got number', { input: '{"v":1}' });
  fails('regex.template_match("a", input.v, "{", "}")', 'eval_type_error',
    'regex.template_match: operand 2 must be string but got array', { input: '{"v":[1]}' });
  fails('regex.template_match("a", "a", input.v, "}")', 'eval_type_error',
    'regex.template_match: operand 3 must be string but got null', { input: '{"v":null}' });
  fails('regex.template_match("a", "a", "{", input.v)', 'eval_type_error',
    'regex.template_match: operand 4 must be string but got boolean', { input: '{"v":true}' });
  fails('regex.template_match("a", "a", "", "}")', 'eval_builtin_error',
    'regex.template_match: empty delimiter');
  fails('regex.template_match("a", "a", "{", "")', 'eval_builtin_error',
    'regex.template_match: empty delimiter');
});

test('a segment Go would reject is a builtin error in Go words', () => {
  badSegment('[', 'missing closing ]: `[`');
  badSegment('(', 'missing closing ): `(`');
  badSegment('*', 'missing argument to repetition operator: `*`');
  badSegment('a**', 'invalid nested repetition operator: `**`');
  badSegment('a{2,1}', 'invalid repeat count: `{2,1}`');
  badSegment('a{1001}', 'invalid repeat count: `{1001}`');
  badSegment('\\y', 'invalid escape sequence: `\\y`');
  badSegment('\\8', 'invalid escape sequence: `\\8`');
  badSegment('(?=a)', 'invalid or unsupported Perl syntax: `(?=`');
  badSegment('[z-a]', 'invalid character class range: `z-a`');
  badSegment('a)', 'unexpected ): `)`');
  badSegment('a\\', 'trailing backslash at end of expression: ``');
});

test('without strict builtin errors a bad segment is simply undefined', () => {
  assert.deepEqual(match('<[>', 'a', '<', '>'), []);
  assert.deepEqual(run('regex.template_match("a", "a", "", "}")'), []);
});
