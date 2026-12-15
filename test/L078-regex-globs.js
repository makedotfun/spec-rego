// L078-regex-globs: regex.globs_match (DESIGN.md "Leaves").
// Expected outcomes are OPA v1.23.0's, through yashtewari/glob-intersection's NonEmpty: only `.`, `*`, `+`, `[`,
// `-`, `]` and `\` are special, a set has no negation, `[]` is the empty set and still matches a `.`, two empty
// patterns match, and a malformed pattern errors in the library's words with a code point position.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (expr, { strict } = {}) => {
  const modules = [`package test\np := ${expr}`];
  return JSON.parse(rego({ modules, query: 'data.test.p = x', strict })).map((row) => row.bindings.x);
};
const globs = (a, b) => run(`regex.globs_match(${JSON.stringify(a)}, ${JSON.stringify(b)})`);
const fails = (a, b, code, message) => {
  assert.throws(
    () => run(`regex.globs_match(${JSON.stringify(a)}, ${JSON.stringify(b)})`, { strict: true }),
    (err) => {
      assert.equal(err.code, code);
      assert.equal(err.message, message);
      return true;
    },
  );
};
const invalid = (a, pos, reason) => fails(
  a,
  'a',
  'eval_builtin_error',
  `regex.globs_match: input:${a}, pos:${pos}, ${reason}: the input provided is invalid`,
);

test('literals, dots and sets intersect token by token', () => {
  assert.deepEqual(globs('abcd', 'abcd'), [true]);
  assert.deepEqual(globs('abcd', '....'), [true]);
  assert.deepEqual(globs('abcd', '.b.d'), [true]);
  assert.deepEqual(globs('abcd', 'abce'), [false]);
  assert.deepEqual(globs('abcd', 'abc'), [false]);
  assert.deepEqual(globs('abc', 'abcd'), [false]);
  assert.deepEqual(globs('[a-c]x', '[b-d]x'), [true]);
  assert.deepEqual(globs('[a-c]x', '[d-f]x'), [false]);
  assert.deepEqual(globs('[abc]', 'b'), [true]);
  assert.deepEqual(globs('[abc]', '[bcd]'), [true]);
  assert.deepEqual(globs('a.a.[0-9]+z', '.b.b2359825792*594823z'), [true]);
});

test('only the seven symbols are special', () => {
  assert.deepEqual(globs('a?c', 'a?c'), [true]);
  assert.deepEqual(globs('a?c', 'abc'), [false]);
  assert.deepEqual(globs('^a$', '^a$'), [true]);
  assert.deepEqual(globs('^a$', 'a'), [false]);
  assert.deepEqual(globs('(a|b)', '(a|b)'), [true]);
  assert.deepEqual(globs('a{2}', 'aa'), [false]);
  assert.deepEqual(globs('[^a]', '^'), [true]);
  assert.deepEqual(globs('[^a]', 'b'), [false]);
  assert.deepEqual(globs('[!a]', '!'), [true]);
  assert.deepEqual(globs('[!a]', 'b'), [false]);
  assert.deepEqual(globs('[.+*]', '\\+'), [true]);
  assert.deepEqual(globs('[[]', '\\['), [true]);
});

test('escapes make literals, inside a set as well', () => {
  assert.deepEqual(globs('a\\.c', 'a.c'), [true]);
  assert.deepEqual(globs('a\\.c', 'abc'), [false]);
  assert.deepEqual(globs('\\[a\\]', '[a]'), [false]);
  assert.deepEqual(globs('[a-z]+\\[[0-9]+\\]', 'foo\\[1\\]'), [true]);
  assert.deepEqual(globs('\\\\', 'a'), [false]);
  assert.deepEqual(globs('\\\\', '\\\\'), [true]);
  assert.deepEqual(globs('[\\]]', '\\]'), [true]);
  assert.deepEqual(globs('[\\--0]', '-'), [true]);
  assert.deepEqual(globs('[\\--0]', '/'), [true]);
  assert.deepEqual(globs('[\\--0]', '1'), [false]);
  assert.deepEqual(globs('\\+', '\\+'), [true]);
  assert.deepEqual(globs('a\\+', 'a+'), [false]);
  assert.deepEqual(globs('a\\+', 'a\\+'), [true]);
});

test('star and plus repeat the token before them', () => {
  assert.deepEqual(globs('[a-z]+', '[0-9]*'), [false]);
  assert.deepEqual(globs('a*', 'b*'), [false]);
  assert.deepEqual(globs('a*', 'a*'), [true]);
  assert.deepEqual(globs('a+', 'a*'), [true]);
  assert.deepEqual(globs('a*', ''), [false]);
  assert.deepEqual(globs('.*', ''), [false]);
  assert.deepEqual(globs('', ''), [true]);
  assert.deepEqual(globs('', 'a'), [false]);
  assert.deepEqual(globs('foo.*bar', 'foobar'), [true]);
  assert.deepEqual(globs('foo.*bar', 'fooalkdsjfbar'), [true]);
  assert.deepEqual(globs('foo.*bar', 'fooba'), [false]);
  assert.deepEqual(globs('ab+', 'a'), [false]);
  assert.deepEqual(globs('ab+', 'abbb'), [true]);
  assert.deepEqual(globs('[ab]+c', '[bc]+'), [true]);
  assert.deepEqual(globs('[ab]+c', '[bc]*'), [true]);
  assert.deepEqual(globs('.*mamama', '.*dadada'), [false]);
  assert.deepEqual(globs('d*', 'd[a-z]+'), [true]);
  assert.deepEqual(globs('.*.*.*.*f', '.*.*.*.*g'), [false]);
  assert.deepEqual(globs('.*.*.*.*f', '.*.*.*.*f'), [true]);
});

test('equal flagged tokens collapse, plus winning', () => {
  assert.deepEqual(globs('a*a*', 'a'), [true]);
  assert.deepEqual(globs('a*a+', ''), [false]);
  assert.deepEqual(globs('a+a*', 'a'), [true]);
  assert.deepEqual(globs('a+a+', 'aa'), [true]);
  assert.deepEqual(globs('[a-c]*[b-d]*', 'b'), [true]);
  assert.deepEqual(globs('.*.*', 'abc'), [true]);
});

test('the empty set matches a dot and nothing else', () => {
  assert.deepEqual(globs('[]', '.'), [true]);
  assert.deepEqual(globs('.', '[]'), [true]);
  assert.deepEqual(globs('[]', '[]'), [false]);
  assert.deepEqual(globs('[]', 'a'), [false]);
  assert.deepEqual(globs('[][]', '..'), [true]);
  assert.deepEqual(globs('[]*', 'a'), [false]);
});

test('ranges are over code points', () => {
  assert.deepEqual(globs('[è-ê]', 'é'), [true]);
  assert.deepEqual(globs('[α-ω]+', 'λ'), [true]);
  assert.deepEqual(globs('😀+', '😀😀'), [true]);
  assert.deepEqual(globs('.', '\n'), [true]);
  assert.deepEqual(globs('[\u0000-\uFFFF]', 'a'), [true]);
});

test('a malformed pattern is a builtin error in the library words', () => {
  invalid('pqrs]', 5, "set-close ']' with no preceding '['");
  invalid(']', 1, "set-close ']' with no preceding '['");
  invalid('\\[]', 3, "set-close ']' with no preceding '['");
  invalid('+', 1, "flag '+' must be preceded by a non-flag");
  invalid('*a', 1, "flag '*' must be preceded by a non-flag");
  invalid('a++', 3, "flag '+' must be preceded by a non-flag");
  invalid('a+*', 3, "flag '*' must be preceded by a non-flag");
  invalid('\\', 0, 'input ends with a \\ (escape) character');
  invalid('abcd\\', 4, 'input ends with a \\ (escape) character');
  invalid('[a\\', 2, 'input ends with a \\ (escape) character');
  invalid('[', 1, 'found [ without matching ]');
  invalid('abcd[asdjfl', 11, 'found [ without matching ]');
  invalid('[][', 3, 'found [ without matching ]');
  invalid('[-a]', 2, "range character '-' must be preceded by a Unicode character");
  invalid('[a-z-0]', 5, "range character '-' must be preceded by a Unicode character");
  invalid('[a-]', 3, "range character '-' must be followed by a Unicode character");
  invalid('[a-', 3, "range character '-' must be followed by a Unicode character");
  invalid('[a--]', 4, "range character '-' cannot be followed by a special symbol");
  invalid('[z-a]', 4, "range is out of order: 'a' comes before 'z' in Unicode");
  invalid('[a-\\]]', 5, "range is out of order: ']' comes before 'a' in Unicode");
});

test('the first pattern errors first, and non-strict is undefined', () => {
  fails(
    ']',
    '+',
    'eval_builtin_error',
    "regex.globs_match: input:], pos:1, set-close ']' with no preceding '[': the input provided is invalid",
  );
  fails(
    'a',
    ']',
    'eval_builtin_error',
    "regex.globs_match: input:], pos:1, set-close ']' with no preceding '[': the input provided is invalid",
  );
  const modules = ['package test\np if { regex.globs_match("pqrs]", "[a-b]+") }'];
  assert.equal(rego({ modules, query: 'data.test.p = x' }), '[]');
});

test('operand types are checked in order', () => {
  const typed = (input, message) => {
    assert.throws(
      () => rego({
        modules: ['package test\np := regex.globs_match(input.a, input.b)'],
        query: 'data.test.p = x',
        input: JSON.stringify(input),
        strict: true,
      }),
      (err) => {
        assert.equal(err.code, 'eval_type_error');
        assert.equal(err.message, message);
        return true;
      },
    );
  };
  typed({ a: 1, b: 'a' }, 'regex.globs_match: operand 1 must be string but got number');
  typed({ a: 'a', b: null }, 'regex.globs_match: operand 2 must be string but got null');
  typed({ a: ']', b: 1 }, 'regex.globs_match: operand 2 must be string but got number');
});
