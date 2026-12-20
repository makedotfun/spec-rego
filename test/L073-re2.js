// L073-re2: the RE2 engine, regex.match, regex.is_valid (DESIGN.md "Leaves").
// Expected outcomes match OPA v1.23.0, whose regex builtins are Go's regexp: RE2 syntax,
// leftmost-first matching, ASCII Perl classes and word boundaries, $ at end of text.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { compileRegex } from '../src/builtins/re2.js';
import { rego } from '../src/index.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const EXAMPLES = JSON.parse(readFileSync(join(HERE, '..', 'examples', 'L073-re2.json'), 'utf8'));

const bindings = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((r) => r.bindings);
const match = (pattern, text) => bindings(
  `x := regex.match(${JSON.stringify(pattern)}, ${JSON.stringify(text)})`,
)[0].x;
const isValid = (pattern) => bindings(`x := regex.is_valid(${JSON.stringify(pattern)})`)[0].x;
const exec = (pattern, text, from) => compileRegex(pattern).exec(text, from);

test('all examples/L073-re2.json cases pass (9 OPA conformance cases)', () => {
  assert.equal(EXAMPLES.length, 9);
  for (const c of EXAMPLES) {
    const opts = { modules: c.modules ?? [], query: c.query, strict: c.strict === true };
    if (c.data !== undefined) opts.data = c.data;
    if (c.input !== undefined) opts.input = c.input;
    assert.deepEqual(JSON.parse(rego(opts)).map((r) => r.bindings), c.expect.result, c.id);
  }
});

test('regex.match: unanchored, anchors, dot, and Go $ at end of text', () => {
  assert.equal(match('b', 'abc'), true);
  assert.equal(match('^b', 'abc'), false);
  assert.equal(match('a$', 'a\n'), false);
  assert.equal(match('(?m)a$', 'a\nb'), true);
  assert.equal(match('(?m)^b', 'a\nb'), true);
  assert.equal(match('.', '\n'), false);
  assert.equal(match('(?s).', '\n'), true);
  assert.equal(match('a\\z', 'a\n'), false);
  assert.equal(match('\\Aabc\\z', 'abc'), true);
  assert.equal(match('', 'anything'), true);
  assert.equal(match('^$', 'something'), false);
});

test('regex.match: classes are ASCII where Go says so, Unicode where it says so', () => {
  assert.equal(match('\\d', '٣'), false);
  assert.equal(match('\\w', 'é'), false);
  assert.equal(match('\\s', '\v'), false);
  assert.equal(match('[[:space:]]', '\v'), true);
  assert.equal(match('[[:alpha:]]+', 'abc123'), true);
  assert.equal(match('^[[:^alpha:]]+$', '123'), true);
  assert.equal(match('\\p{Greek}+', 'αβγ'), true);
  assert.equal(match('\\pL+', 'héllo'), true);
  assert.equal(match('^\\P{L}+$', '123'), true);
  assert.equal(match('[\\p{Han}]', '漢'), true);
  assert.equal(match('[]a]+', ']a]'), true);
  assert.equal(match('[^]a]+', 'bcd'), true);
  assert.equal(match('^[a-]+$', 'a-a'), true);
  assert.equal(match('\\bfoo\\b', 'a foo bar'), true);
});

test('regex.match: repetition, alternation, flags, escapes', () => {
  assert.equal(match('^a{2,4}$', 'aaa'), true);
  assert.equal(match('^a{2,4}$', 'aaaaa'), false);
  assert.equal(match('^(ab)+$', 'ababab'), true);
  assert.equal(match('colou?r', 'color'), true);
  assert.equal(match('(?i)hello', 'HELLO'), true);
  assert.equal(match('(?i)[^a]', 'A'), false);
  assert.equal(match('(?i)K', 'K'), true);
  assert.equal(match('(?i)s', 'ſ'), true);
  assert.equal(match('\\Qa+b\\E', 'a+b'), true);
  assert.equal(match('\\101', 'A'), true);
  assert.equal(match('\\x{1F600}', '😀'), true);
  assert.equal(match('a{,2}', 'a{,2}'), true);
  assert.equal(match('(?U)^a+$', 'aaa'), true);
});

test('regex.is_valid: good patterns, bad patterns, non-strings', () => {
  for (const pattern of ['', 'a', '(a|b)*', '[a-z]', '(?i)a', 'a{0,1000}', '(?P<x>a)', '[]]']) {
    assert.equal(isValid(pattern), true, pattern);
  }
  for (const pattern of ['++', '*', '(', ')', '[', 'a**', 'a{2,1}', '\\1', '(?=a)', '[z-a]',
    '[[:foo:]]', '\\p{Foo}', '\\e', '(?z)', 'a{1001}', '{2}', '[\\b]']) {
    assert.equal(isValid(pattern), false, pattern);
  }
  assert.deepEqual(bindings('x := regex.is_valid(data.num)', { data: '{"num":10}' }), [{ x: false }]);
  assert.deepEqual(bindings('x := regex.is_valid(data.v)', { data: '{"v":null}' }), [{ x: false }]);
});

test('a bad pattern is undefined, and under strict a builtin error in Go words', () => {
  assert.deepEqual(bindings('x := regex.match("$^[[[", "something")'), []);
  assert.throws(
    () => rego({ query: 'x := regex.match("$^[[[", "something")', strict: true }),
    (err) => err.name === 'RegoError' && err.code === 'eval_builtin_error'
      && err.message === 'regex.match: error parsing regexp: missing closing ]: `[[[`',
  );
  assert.throws(
    () => rego({ query: 'x := regex.match(data.num, "something")', data: '{"num":1}', strict: true }),
    (err) => err.code === 'eval_type_error'
      && err.message === 'regex.match: operand 1 must be string but got number',
  );
  assert.throws(
    () => compileRegex('a**'),
    (err) => err.message === 'error parsing regexp: invalid nested repetition operator: `**`',
  );
});

test('compileRegex exec: leftmost-first captures, names, offsets, from', () => {
  assert.deepEqual(exec('(a|ab)(c|bcd)', 'abcd').submatches, ['abcd', 'a', 'bcd']);
  assert.deepEqual(exec('a+?', 'aaa').submatches, ['a']);
  assert.deepEqual(exec('(?U)a+', 'aaa').submatches, ['a']);
  assert.deepEqual(exec('(a)(b)?', 'a').submatches, ['a', 'a', null]);
  const named = compileRegex('(?P<word>\\w+)-(?<num>\\d+)');
  assert.deepEqual(named.names, ['', 'word', 'num']);
  assert.equal(named.groupCount, 2);
  const found = named.exec('xx abc-123 yy');
  assert.equal(found.text, 'abc-123');
  assert.equal(found.index, 3);
  assert.deepEqual(found.groups.map((g) => [g.name, g.text]), [['word', 'abc'], ['num', '123']]);
  assert.equal(exec('\\d+', 'a1b22', 2).text, '22');
  assert.equal(exec('^b', 'ab', 1), null);
  assert.equal(exec('😀+', 'a😀😀b').index, 1);
  assert.equal(exec('😀+', 'a😀😀b').cpIndex, 1);
  assert.equal(exec('z+', 'abc'), null);
});

test('no catastrophic backtracking', () => {
  assert.equal(match('(a+)+$', `${'a'.repeat(20000)}b`), false);
  assert.equal(match('(a|aa)+$', `${'a'.repeat(20000)}b`), false);
  assert.equal(match('.*.*.*b', 'a'.repeat(20000)), false);
});
