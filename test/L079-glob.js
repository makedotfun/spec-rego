// L079-glob. Exercise the policy boundary, including undefined vs. false.
// Reference behavior: OPA v1.23.0 with dynamic inputs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rego } from '../src/index.js';

const matchQuery = 'v := glob.match(input[0], input[1], input[2])';
const quoteQuery = 'v := glob.quote_meta(input)';
function evaluate(data, strict = true, query = matchQuery) {
  return rego({ query, input: JSON.stringify(data), strict });
}

function value(data, query) {
  return JSON.parse(evaluate(data, true, query))[0].bindings.v;
}

function expectMatch(pattern, delimiters, input, expected) {
  assert.equal(value([pattern, delimiters, input]), expected, pattern);
}

function failure(data, message, code = 'eval_builtin_error') {
  assert.equal(evaluate(data, false), '[]');
  assert.throws(() => evaluate(data), { code, message: 'glob.match: ' + message });
}

test('whole input, empty strings, default separators and null', () => {
  expectMatch('', null, '', true);
  expectMatch('', null, 'a', false);
  expectMatch('a', null, 'ba', false);
  expectMatch('a*', [], 'a', true);
  expectMatch('*', [], 'x.y', false);
  expectMatch('*', null, 'x.y', true);
  expectMatch('*', ['/'], 'x.y', true);
  expectMatch('**', ['/', '.'], 'x./y', true);
  expectMatch('?', ['.', '/'], '/', false);
  expectMatch('[./]', ['/', '.'], '.', true);
  expectMatch('a/**/b', ['/'], 'a/b', false);
});

test('each ? consumes one code point, including astral characters', () => {
  expectMatch('?', [], '🚂', true);
  expectMatch('?', [], 'e\u0301', false);
  expectMatch('??', [], 'e\u0301', true);
  expectMatch('?', null, '\n', true);
  expectMatch('?', null, '\0', true);
  expectMatch('?', ['🚂', '🚂'], '🚂', false);
  expectMatch('[🍉-🍎]', null, '🍊', true);
  expectMatch('[!a-z]', [], '.', true);
  expectMatch('[!a-z]', [], 'z', false);
  expectMatch('[\\]]', [], ']', true);
});

test('nested and empty alternatives preserve their continuation', () => {
  expectMatch('x{a,{bc,}}z', null, 'xz', true);
  expectMatch('x{a,{bc,}}z', null, 'xbcz', true);
  expectMatch('x{a,{bc,}}z', null, 'xbc', false);
  expectMatch('{ab,a}b', null, 'ab', true);
  expectMatch('{ab,a}b', null, 'abb', true);
  expectMatch('{a\\,b,c}', null, 'a,b', true);
  expectMatch('a,b}', null, 'a,b}', true);
  expectMatch('{,**/}*.md', ['/'], 'a/b/c.md', true);
});

test('class EOF and top-level escapes have distinct UTF-8 byte errors', () => {
  for (const [pattern, pos] of [['[\\', 2], ['é[\\', 4], ['🌻[!a\\', 8], ['[a-', 3]]) {
    failure([pattern, null, ''], 'glob: syntax error at ' + pos + ': unexpected end of input');
  }
  failure(['é\\', null, ''], 'glob: syntax error at 3: trailing backslash');
  failure(['[z-a]', null, ''], 'glob: syntax error at 5: range hi character is less than lo');
  failure(['[]', null, ''], 'glob: syntax error at 2: could not parse range');
  failure(['[a-bc]', null, ''], 'glob: syntax error at 5: expected close range character');
});

test('type errors precede pattern compilation and preserve operand order', () => {
  const code = 'eval_type_error';
  failure([1, false, 2], 'operand 1 must be string but got number', code);
  failure(['[', false, 2], 'operand 2 must be one of {array, null} but got boolean', code);
  failure(['[', [true], 2], 'operand 2 must be array of strings but got array containing boolean', code);
  for (const part of ['', 'xy', 'e\u0301']) {
    failure(['*', [part], ''], 'operand 2 must be array of runes but got array containing string', code);
  }
  failure(['[', null, 2], 'operand 3 must be string but got number', code);
});

test('quoting is literal including commas, backslashes and line breaks', () => {
  assert.equal(value('a*b?c[d]{e,f}', quoteQuery), 'a\\*b\\?c\\[d\\]\\{e,f\\}');
  for (const s of ['', '🚂?[]*\\', 'a\nb', '\0', '{{x,y},z}', '!.-+^/$()', 'a\\']) {
    const quoted = value(s, quoteQuery);
    expectMatch(quoted, [], s, true);
    expectMatch(quoted, [], s + 'a', false);
  }
  assert.equal(evaluate(17, false, quoteQuery), '[]');
  assert.throws(() => evaluate(17, true, quoteQuery), { code: 'eval_type_error' });
});

test('symbolic choices and deep nesting do not expand or recurse', () => {
  const p = '{a,b}'.repeat(200);
  expectMatch(p, null, 'ba'.repeat(100), true);
  expectMatch(p, null, 'ba'.repeat(99) + 'bc', false);
  expectMatch('{'.repeat(3000) + 'x' + '}'.repeat(3000), null, 'x', true);
  expectMatch('*a'.repeat(100) + 'z', null, 'a'.repeat(350), false);
});
