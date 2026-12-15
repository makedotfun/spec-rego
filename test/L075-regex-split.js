// L075-regex-split: regex.split (DESIGN.md "Leaves").
// Expected outcomes are OPA v1.23.0's over Go's regexp Split(s, -1): the substrings between the
// successive non-overlapping leftmost-first matches, Go's empty-match walk, and Split's own edges
// (a non-empty pattern on "" is [""], the empty pattern on "" is [], and empty matches at the ends
// yield no leading or trailing piece).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (expr, { input, strict } = {}) => {
  const modules = [`package test\np := ${expr}`];
  return JSON.parse(rego({ modules, query: 'data.test.p = x', input, strict })).map((row) => row.bindings.x);
};
const split = (pattern, text) => run(`regex.split(${JSON.stringify(pattern)}, ${JSON.stringify(text)})`);
const fails = (expr, code, message, opts = {}) => {
  assert.throws(() => run(expr, { strict: true, ...opts }), (err) => {
    assert.equal(err.code, code);
    assert.equal(err.message, message);
    return true;
  });
};
const badPattern = (pattern, fragment) => {
  fails(`regex.split(${JSON.stringify(pattern)}, "x")`, 'eval_builtin_error',
    `regex.split: error parsing regexp: ${fragment}`);
};

test('the public examples', () => {
  assert.deepEqual(split('^[a-z]+\\[[0-9]+\\]$', ''), [['']]);
  assert.deepEqual(split('^[a-z]+', 'foobar baz'), [['', ' baz']]);
  assert.deepEqual(split('[a-z]+$', 'foobar baz'), [['foobar ', '']]);
  assert.deepEqual(split('^[a-z]+$', 'foobar baz'), [['foobar baz']]);
  assert.deepEqual(split('^[a-z ]+$', 'foobar baz'), [['', '']]);
  assert.deepEqual(split('a', 'banana'), [['b', 'n', 'n', '']]);
  assert.deepEqual(split('z+', 'pizza'), [['pi', 'a']]);
});

test('pieces between matches, no match, and matches at the ends', () => {
  assert.deepEqual(split(',', 'a,b,c'), [['a', 'b', 'c']]);
  assert.deepEqual(split(',', ',a,,b,'), [['', 'a', '', 'b', '']]);
  assert.deepEqual(split('z', 'abc'), [['abc']]);
  assert.deepEqual(split('abc', 'abc'), [['', '']]);
  assert.deepEqual(split('[0-9]+', 'a1b22c333'), [['a', 'b', 'c', '']]);
  assert.deepEqual(split('\\s+', 'a b\tc\nd'), [['a', 'b', 'c', 'd']]);
  assert.deepEqual(split('a|ab', 'xabx'), [['x', 'bx']]); // leftmost-first: `a` wins over `ab`
  assert.deepEqual(split('(a)(b)?', 'xabxa'), [['x', 'x', '']]); // groups are not pieces
  assert.deepEqual(split('(?P<sep>,)', 'a,b'), [['a', 'b']]);
});

test('empty matches and the empty string are Go\'s Split edges', () => {
  assert.deepEqual(split('', ''), [[]]);
  assert.deepEqual(split('a*', ''), [['']]);
  assert.deepEqual(split('z', ''), [['']]);
  assert.deepEqual(split('', 'abc'), [['a', 'b', 'c']]);
  assert.deepEqual(split('x*', 'ab'), [['a', 'b']]);
  assert.deepEqual(split('b*', 'ab'), [['a', '']]);
  assert.deepEqual(split('a*', 'baaab'), [['b', 'b']]);
  assert.deepEqual(split('a*', 'aaa'), [['', '']]);
  assert.deepEqual(split('a*', 'abaabaccadaaae'), [['', 'b', 'b', 'c', 'c', 'd', 'e']]);
  assert.deepEqual(split('^', 'ab'), [['ab']]);
  assert.deepEqual(split('$', 'ab'), [['ab']]);
  assert.deepEqual(split('^|$', 'ab'), [['ab']]);
  assert.deepEqual(split('a{0}', 'ba'), [['b', 'a']]);
});

test('anchors, dot, flags and classes', () => {
  assert.deepEqual(split('(?m)^', 'a\nb'), [['a\n', 'b']]);
  assert.deepEqual(split('(?m)$', 'a\nb'), [['a', '\nb']]);
  assert.deepEqual(split('.', 'a\nb'), [['', '\n', '']]);
  assert.deepEqual(split('(?i)A', 'banana'), [['b', 'n', 'n', '']]);
  assert.deepEqual(split('(?i:a)b', 'Ab aB AB'), [['', ' aB AB']]);
  assert.deepEqual(split('a+?', 'aaa'), [['', '', '', '']]);
  assert.deepEqual(split('(?U)a+', 'aaa'), [['', '', '', '']]);
  assert.deepEqual(split('[[:alpha:]]+', 'ab1cd'), [['', '1', '']]);
  assert.deepEqual(split('[^a-c]+', 'abcXYZabc'), [['abc', 'abc']]);
  assert.deepEqual(split('\\d+', 'a1b22'), [['a', 'b', '']]);
  assert.deepEqual(split('\\Q.\\E', 'a.bxc'), [['a', 'bxc']]);
});

test('unicode classes and code points', () => {
  assert.deepEqual(split('\\p{Greek}+', 'aαβb'), [['a', 'b']]);
  assert.deepEqual(split('😀', 'x😀y😀'), [['x', 'y', '']]);
  assert.deepEqual(split('', '😀x'), [['😀', 'x']]);
  assert.deepEqual(split('\\x{1F600}', 'a😀b'), [['a', 'b']]);
});

test('operand type errors, in operand order', () => {
  fails('regex.split(input.p, "a")', 'eval_type_error',
    'regex.split: operand 1 must be string but got number', { input: '{"p":1}' });
  fails('regex.split("a", input.s)', 'eval_type_error',
    'regex.split: operand 2 must be string but got boolean', { input: '{"s":true}' });
  fails('regex.split(input.p, input.s)', 'eval_type_error',
    'regex.split: operand 1 must be string but got null', { input: '{"p":null,"s":1}' });
  // A wrong second operand is reported before the pattern is compiled.
  fails('regex.split("[", input.s)', 'eval_type_error',
    'regex.split: operand 2 must be string but got number', { input: '{"s":1}' });
});

test('a malformed pattern is a builtin error in Go\'s words', () => {
  badPattern('[', 'missing closing ]: `[`');
  badPattern('(', 'missing closing ): `(`');
  badPattern('a)', 'unexpected ): `a)`');
  badPattern('*a', 'missing argument to repetition operator: `*`');
  badPattern('a**', 'invalid nested repetition operator: `**`');
  badPattern('[z-a]', 'invalid character class range: `z-a`');
  badPattern('\\y', 'invalid escape sequence: `\\y`');
  badPattern('(?=a)', 'invalid or unsupported Perl syntax: `(?=`');
  badPattern('a{2,1}', 'invalid repeat count: `{2,1}`');
  badPattern('a{1001}', 'invalid repeat count: `{1001}`');
  badPattern('\\', 'trailing backslash at end of expression: ``');
  // Compiled even when the text is empty, and without strict errors the call is undefined.
  fails('regex.split("[", "")', 'eval_builtin_error',
    'regex.split: error parsing regexp: missing closing ]: `[`');
  assert.deepEqual(run('regex.split("[", "x")'), []);
});
