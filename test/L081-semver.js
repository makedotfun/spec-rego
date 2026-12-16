// L081-semver: semver.is_valid, semver.compare (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const value = (query, extra = {}) => JSON.parse(rego({ query, ...extra }))[0].expressions[0].value;
const valid = (text) => value(`semver.is_valid(${JSON.stringify(text)})`);
const compare = (a, b) => value(`semver.compare(${JSON.stringify(a)}, ${JSON.stringify(b)})`);

test('is_valid: the strict shape', () => {
  for (const text of ['0.0.0', '1.2.3', 'v1.2.3', '1.2.3-0', '1.2.3-0a', '1.2.3-alpha.1', '1.2.3+01', '1.2.3-rc.1+build.5']) {
    assert.equal(valid(text), true, text);
  }
  for (const text of ['1', '1.2', '1.2.3.4', '01.2.3', '1.02.3', '1.2.03', '1.2.3-01', '1.2.3-alpha.01', '1.2.3-', '1.2.3+', '1.2.3-a..b', '1.2.3-a_b', 'V1.2.3', ' 1.2.3', '9223372036854775808.0.0']) {
    assert.equal(valid(text), false, text);
  }
  assert.equal(value('semver.is_valid(1)'), false);
  assert.equal(value('semver.is_valid(null)'), false);
  assert.equal(value('semver.is_valid([1, 2, 3])'), false);
});

test('compare: core, pre-release precedence, metadata ignored', () => {
  assert.equal(compare('1.0.0', '2.0.0'), -1);
  assert.equal(compare('2.0.0', '1.0.0'), 1);
  assert.equal(compare('1.0.0', '1.0.0'), 0);
  assert.equal(compare('v1.2.3', '1.2.3'), 0);
  assert.equal(compare('1.2.3+build', '1.2.3+other'), 0);
  assert.equal(compare('1.0.0-alpha', '1.0.0'), -1);
  assert.equal(compare('1.0.0-alpha', '1.0.0-alpha.1'), -1);
  assert.equal(compare('1.0.0-alpha.1', '1.0.0-alpha.beta'), -1);
  assert.equal(compare('1.0.0-alpha.beta', '1.0.0-beta'), -1);
  assert.equal(compare('1.0.0-beta', '1.0.0-beta.2'), -1);
  assert.equal(compare('1.0.0-beta.2', '1.0.0-beta.11'), -1);
  assert.equal(compare('1.0.0-beta.11', '1.0.0-rc.1'), -1);
  assert.equal(compare('1.0.0-rc.1', '1.0.0'), -1);
});

test('compare: an invalid operand is a builtin error, operand 1 first', () => {
  const strictError = (query, code, message) => assert.throws(
    () => rego({ query, strict: true }),
    (err) => err.code === code && err.message === message,
    query,
  );
  strictError('semver.compare("1", "1.0.0")', 'eval_builtin_error', 'semver.compare: operand 1: string "1" is not a valid SemVer');
  strictError('semver.compare("1.0.0", "1.02.3")', 'eval_builtin_error', 'semver.compare: operand 2: string "1.02.3" is not a valid SemVer');
  assert.throws(
    () => rego({ query: 'semver.compare(input.x, "1.0.0")', input: '{"x":1}', strict: true }),
    (err) => err.code === 'eval_type_error' && err.message === 'semver.compare: operand 1 must be string but got number',
  );
  assert.equal(rego({ query: 'semver.compare("1", "1.0.0")' }), '[]');
});
