// L081-semver: semver.is_valid and semver.compare, strict SemVer with OPA's errors.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, extra = {}) => rego({ query, ...extra });
const value = (query, extra = {}) => JSON.parse(run(query, extra))[0].bindings.x;
const valid = (s) => value(`x := semver.is_valid(${JSON.stringify(s)})`);
const compare = (a, b) => value(`x := semver.compare(${JSON.stringify(a)}, ${JSON.stringify(b)})`);

test('valid versions', () => {
  for (const s of [
    '0.0.0', '1.2.3', '10.20.30', '1.0.0-alpha', '1.0.0-alpha.1', '1.0.0-0.3.7',
    '1.0.0-x-y-z.-', '1.0.0-alpha+001', '1.0.0+21AF26D3', '1.0.0-alpha-beta',
    '1.2.3-0a', '1.2.3+01', '9223372036854775807.0.0', '1.2.3-rc.1+build.5',
  ]) assert.equal(valid(s), true, s);
});

test('invalid versions', () => {
  for (const s of [
    '', '1', '1.2', '1.2.3.4', 'v1.2.3', 'V1.2.3', '01.2.3', '1.02.3', '1.2.03',
    '1.2.3-01', '1.2.3-alpha.01', '1.2.3-', '1.2.3+', '1.2.3-alpha..1', '1.2.3-alpha.',
    '1.2.3+.build', '1.2.3+build.', '1.2.3-alpha_beta', '1.2.3-alpha beta', ' 1.2.3',
    '1.2.3 ', '1.2.3\n', '-1.2.3', '+1.2.3', '1.2.x', 'a.b.c', '1.2.3-+build',
    '1.2.3-alpha+build+more', '9223372036854775808.0.0', '1.9223372036854775808.0',
    '1.2.9223372036854775808', '1.2.3-é',
  ]) assert.equal(valid(s), false, s);
});

test('is_valid answers false for non-strings', () => {
  assert.equal(value('x := semver.is_valid(1)'), false);
  assert.equal(value('x := semver.is_valid(null)'), false);
  assert.equal(value('x := semver.is_valid(true)'), false);
  assert.equal(value('x := semver.is_valid(input)', { input: '["1.2.3"]' }), false);
  assert.equal(value('x := semver.is_valid(input)', { input: '{"v":"1.2.3"}' }), false);
  assert.equal(value('x := semver.is_valid(input)', { input: '"1.2.3"' }), true);
});

test('compare orders the core numerically and ignores build metadata', () => {
  assert.equal(compare('1.0.0', '2.0.0'), -1);
  assert.equal(compare('2.0.0', '1.0.0'), 1);
  assert.equal(compare('1.0.0', '1.0.0'), 0);
  assert.equal(compare('1.9.0', '1.10.0'), -1);
  assert.equal(compare('1.0.9', '1.0.10'), -1);
  assert.equal(compare('9007199254740993.0.0', '9007199254740992.0.0'), 1);
  assert.equal(compare('1.2.3+01', '1.2.3+2'), 0);
  assert.equal(compare('1.2.3+build', '1.2.3'), 0);
});

test('compare orders pre-releases by SemVer precedence', () => {
  const chain = [
    '1.0.0-alpha', '1.0.0-alpha.1', '1.0.0-alpha.beta', '1.0.0-beta',
    '1.0.0-beta.2', '1.0.0-beta.11', '1.0.0-rc.1', '1.0.0',
  ];
  for (let i = 0; i + 1 < chain.length; i += 1) {
    assert.equal(compare(chain[i], chain[i + 1]), -1, `${chain[i]} < ${chain[i + 1]}`);
    assert.equal(compare(chain[i + 1], chain[i]), 1, `${chain[i + 1]} > ${chain[i]}`);
    assert.equal(compare(chain[i], chain[i]), 0, chain[i]);
  }
  assert.equal(compare('1.2.3-0', '1.2.3-1'), -1);
  assert.equal(compare('1.2.3-1', '1.2.3-alpha'), -1);
  assert.equal(compare('1.2.3-alpha', '1.2.3-beta'), -1);
  assert.equal(compare('1.2.3-Z', '1.2.3-a'), -1);
  assert.equal(compare('1.2.3-alpha+build', '1.2.3-alpha'), 0);
});

test('the output argument form binds the result', () => {
  assert.equal(value('semver.compare("1.0.0", "2.0.0", x)'), -1);
  assert.equal(value('semver.is_valid("1.0.0", x)'), true);
});

test('compare refuses invalid versions in OPA words, fatal only when strict', () => {
  const errors = [
    ['semver.compare("1", "1.0.0")', undefined, 'eval_builtin_error',
      'semver.compare: operand 1: string "1" is not a valid SemVer'],
    ['semver.compare("1.0.0", "1")', undefined, 'eval_builtin_error',
      'semver.compare: operand 2: string "1" is not a valid SemVer'],
    ['semver.compare("1.02.3", "1.2.3")', undefined, 'eval_builtin_error',
      'semver.compare: operand 1: string "1.02.3" is not a valid SemVer'],
    ['semver.compare(input, "1.0.0")', '1', 'eval_type_error',
      'semver.compare: operand 1 must be string but got number'],
    ['semver.compare("1.0.0", input)', '["1.0.0"]', 'eval_type_error',
      'semver.compare: operand 2 must be string but got array'],
    ['semver.compare(input, "1.0.0")', 'null', 'eval_type_error',
      'semver.compare: operand 1 must be string but got null'],
  ];
  for (const [query, input, code, message] of errors) {
    const extra = input === undefined ? {} : { input };
    assert.throws(
      () => run(`x := ${query}`, { ...extra, strict: true }),
      (err) => err.name === 'RegoError' && err.code === code && err.message === message,
      query,
    );
    assert.equal(run(`x := ${query}`, extra), '[]', query);
  }
});

test('an invalid version with characters to escape is quoted as Go quotes it', () => {
  assert.throws(
    () => run('x := semver.compare("a\\"b\\n", "1.0.0")', { strict: true }),
    (err) => err.code === 'eval_builtin_error'
      && err.message === 'semver.compare: operand 1: string "a\\"b\\n" is not a valid SemVer',
  );
});
