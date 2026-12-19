// L081-semver: semver.is_valid, semver.compare (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's:
// strict SemVer (no leading zeros outside build metadata, no empty section), is_valid false for a
// non-string, and compare by SemVer precedence with build metadata ignored.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings?.x);
const valid = (s) => bound(`x := semver.is_valid("${s}")`);
const cmp = (a, b) => bound(`x := semver.compare("${a}", "${b}")`);

test('is_valid accepts strict versions and refuses the rest', () => {
  for (const s of ['1.0.0', '0.0.0', '1.2.3-alpha.1', '1.2.3-0', '1.2.3-0a', '1.2.3+01', '1.2.3-rc.1+build.5']) {
    assert.deepEqual(valid(s), [true], s);
  }
  for (const s of ['1', '1.2', '01.2.3', '1.02.3', '1.2.03', '1.2.3-01', '1.2.3-alpha.01', '1.2.3-', '1.2.3+',
    '1.2.3-alpha..1', '1.2.3.4', '', 'a.b.c', '1.2.x']) {
    assert.deepEqual(valid(s), [false], s);
  }
  assert.deepEqual(bound('x := semver.is_valid(1)'), [false]);
  assert.deepEqual(bound('x := semver.is_valid(null)'), [false]);
});

test('compare follows SemVer precedence', () => {
  assert.deepEqual(cmp('1.0.0', '2.0.0'), [-1]);
  assert.deepEqual(cmp('2.0.0', '1.0.0'), [1]);
  assert.deepEqual(cmp('1.0.0', '1.0.0'), [0]);
  assert.deepEqual(cmp('1.2.3+01', '1.2.3+2'), [0]);
  assert.deepEqual(cmp('1.2.3-0', '1.2.3-1'), [-1]);
  // The semver.org precedence chain.
  const chain = ['1.0.0-alpha', '1.0.0-alpha.1', '1.0.0-alpha.beta', '1.0.0-beta', '1.0.0-beta.2',
    '1.0.0-beta.11', '1.0.0-rc.1', '1.0.0'];
  for (let i = 0; i + 1 < chain.length; i += 1) {
    assert.deepEqual(cmp(chain[i], chain[i + 1]), [-1], `${chain[i]} < ${chain[i + 1]}`);
    assert.deepEqual(cmp(chain[i + 1], chain[i]), [1], `${chain[i + 1]} > ${chain[i]}`);
  }
});

test('an invalid operand errors strictly and is undefined otherwise', () => {
  assert.deepEqual(cmp('1', '1.0.0'), []);
  assert.throws(() => rego({ query: 'x := semver.compare("1", "1.0.0")', strict: true }), {
    name: 'RegoError', code: 'eval_builtin_error',
    message: 'semver.compare: operand 1: string "1" is not a valid SemVer',
  });
  assert.throws(() => rego({ query: 'x := semver.compare("1.0.0", "1.02.3")', strict: true }), {
    name: 'RegoError', code: 'eval_builtin_error',
    message: 'semver.compare: operand 2: string "1.02.3" is not a valid SemVer',
  });
});
