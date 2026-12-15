// L081-semver: semver.is_valid, semver.compare. Expected outcomes are OPA v1.23.0's: strict Semantic
// Versioning 2.0.0, build metadata ignored in precedence.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings.x);
const valid = (s) => run(`x = semver.is_valid(${JSON.stringify(s)})`)[0];
const compare = (a, b) => run(`x = semver.compare(${JSON.stringify(a)}, ${JSON.stringify(b)})`)[0];
const fails = (a, b, message) => {
  assert.throws(
    () => run(`x = semver.compare(${JSON.stringify(a)}, ${JSON.stringify(b)})`, { strict: true }),
    (err) => {
      assert.equal(err.code, 'eval_builtin_error');
      assert.equal(err.message, message);
      return true;
    },
  );
};

test('valid versions', () => {
  for (const s of [
    '0.0.0',
    '1.2.3',
    '10.20.30',
    '1.0.0-alpha',
    '1.0.0-alpha.1',
    '1.0.0-0.3.7',
    '1.0.0-x-y-z.-',
    '1.0.0-alpha+001',
    '1.0.0+21AF26D3-117B344092-bd',
    '1.2.3-0a',
    '1.2.3+01',
    '18446744073709551615.0.0',
  ]) {
    assert.equal(valid(s), true, s);
  }
});

test('invalid versions and non-strings', () => {
  for (const s of [
    '',
    '1',
    '1.2',
    '1.2.3.4',
    'v1.2.3',
    '01.2.3',
    '1.02.3',
    '1.2.03',
    '1.2.3-01',
    '1.2.3-alpha.01',
    '1.2.3-',
    '1.2.3+',
    '1.2.3-alpha..1',
    '1.2.3-alpha_beta',
    '1.2.3 ',
    ' 1.2.3',
    '-1.2.3',
    '18446744073709551616.0.0',
  ]) {
    assert.equal(valid(s), false, s);
  }
  assert.deepEqual(run('x = semver.is_valid(input.x)', { input: '{"x":1}' }), [false]);
  assert.deepEqual(run('x = semver.is_valid(input.x)', { input: '{"x":null}' }), [false]);
  assert.deepEqual(run('x = semver.is_valid(input.x)', { input: '{"x":["1.2.3"]}' }), [false]);
});

test('precedence, the SemVer ordering chain', () => {
  const chain = [
    '1.0.0-alpha',
    '1.0.0-alpha.1',
    '1.0.0-alpha.beta',
    '1.0.0-beta',
    '1.0.0-beta.2',
    '1.0.0-beta.11',
    '1.0.0-rc.1',
    '1.0.0',
  ];
  for (let i = 0; i + 1 < chain.length; i++) {
    assert.equal(compare(chain[i], chain[i + 1]), -1, `${chain[i]} < ${chain[i + 1]}`);
    assert.equal(compare(chain[i + 1], chain[i]), 1);
    assert.equal(compare(chain[i], chain[i]), 0);
  }
  assert.equal(compare('2.1.1', '2.1.0'), 1);
  assert.equal(compare('1.10.0', '1.9.0'), 1);
  assert.equal(compare('1.2.3-1', '1.2.3-alpha'), -1); // numeric below alphanumeric
  assert.equal(compare('1.2.3-0', '1.2.3-1'), -1);
  assert.equal(compare('1.2.3+01', '1.2.3+2'), 0); // build metadata ignored
  assert.equal(compare('1.2.3-rc.1+build', '1.2.3'), -1);
});

test('compare errors name the operand', () => {
  fails('1', '1.0.0', 'semver.compare: operand 1: string "1" is not a valid SemVer');
  fails('1.0.0', '1', 'semver.compare: operand 2: string "1" is not a valid SemVer');
  fails('1.02.3', '1.2.3', 'semver.compare: operand 1: string "1.02.3" is not a valid SemVer');
  // Non-strict, an invalid version leaves the call undefined.
  assert.deepEqual(run('x = semver.compare("1", "1.0.0")'), []);
});
