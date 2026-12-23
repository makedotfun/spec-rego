// L081-semver: semver.is_valid, semver.compare. Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (query, input) => JSON.parse(rego({ query, input })).map((row) => row.bindings?.x);
const valid = (s) => bound(`x := semver.is_valid(${JSON.stringify(s)})`)[0];
const cmp = (a, b) => bound(`x := semver.compare(${JSON.stringify(a)}, ${JSON.stringify(b)})`)[0];

test('is_valid: core, pre-release and metadata shapes', () => {
  for (const s of ['0.0.0', '1.2.3', 'v1.2.3', '1.2.3-alpha.1', '1.2.3-0a', '1.2.3-x-y-z.-', '1.2.3+01', '1.2.3-rc.1+build.5']) {
    assert.equal(valid(s), true, s);
  }
  for (const s of ['', '1', '1.2', '1.2.3.4', 'V1.2.3', '01.2.3', '1.02.3', '1.2.03', '1.2.3-', '1.2.3+', '1.2.3-01', '1.2.3-alpha..1', '1.2.3-alpha_1', '9223372036854775808.0.0', ' 1.2.3', '1.2.3 ']) {
    assert.equal(valid(s), false, s);
  }
  assert.deepEqual(bound('x := semver.is_valid(input)', '1'), [false]);
  assert.deepEqual(bound('x := semver.is_valid(input)', 'null'), [false]);
});

test('compare: precedence, pre-release ordering, metadata ignored', () => {
  assert.equal(cmp('1.0.0', '2.0.0'), -1);
  assert.equal(cmp('2.1.1', '2.1.0'), 1);
  assert.equal(cmp('1.0.0-alpha', '1.0.0-alpha.1'), -1);
  assert.equal(cmp('1.0.0-alpha.1', '1.0.0-alpha.beta'), -1);
  assert.equal(cmp('1.0.0-alpha.beta', '1.0.0-beta'), -1);
  assert.equal(cmp('1.0.0-beta', '1.0.0-beta.2'), -1);
  assert.equal(cmp('1.0.0-beta.2', '1.0.0-beta.11'), -1);
  assert.equal(cmp('1.0.0-beta.11', '1.0.0-rc.1'), -1);
  assert.equal(cmp('1.0.0-rc.1', '1.0.0'), -1);
  assert.equal(cmp('1.2.3+01', '1.2.3+2'), 0);
  assert.equal(cmp('v1.2.3', '1.2.3'), 0);
  // A numeric pre-release identifier past int64 clamps, as Go's Atoi leaves it.
  assert.equal(cmp('1.0.0-99999999999999999999', '1.0.0-9223372036854775807'), 0);
});

test('compare: invalid versions are undefined, and an error when strict', () => {
  assert.deepEqual(bound('x := semver.compare("1", "1.0.0")'), []);
  assert.deepEqual(bound('x := semver.compare("1.0.0", "1.02.3")'), []);
  assert.throws(
    () => rego({ query: 'x := semver.compare("1", "1.0.0")', strict: true }),
    (e) => e.code === 'eval_builtin_error' && e.message === 'semver.compare: operand 1: string "1" is not a valid SemVer',
  );
  assert.throws(
    () => rego({ query: 'x := semver.compare("1.0.0", input)', input: '1', strict: true }),
    (e) => e.code === 'eval_type_error' && e.message === 'semver.compare: operand 2 must be string but got number',
  );
});
