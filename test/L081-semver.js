// L081-semver: semver.is_valid, semver.compare (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (query) => JSON.parse(rego({ query })).map((row) => row.bindings?.x);

test('is_valid: strict SemVer, any operand', () => {
  assert.deepEqual(
    bound('x := [semver.is_valid("0.0.0"), semver.is_valid("1.2.3-alpha.1+build.01"), semver.is_valid("v1.2.3"), semver.is_valid("1.2"), semver.is_valid("1.2.3-01"), semver.is_valid(123), semver.is_valid(null)]'),
    [[true, true, false, false, false, false, false]],
  );
});

test('compare: core, pre-release precedence, build metadata ignored', () => {
  assert.deepEqual(
    bound('x := [semver.compare("1.0.0-alpha", "1.0.0-alpha.1"), semver.compare("1.0.0-alpha.1", "1.0.0-alpha.beta"), semver.compare("1.0.0-alpha.beta", "1.0.0-beta"), semver.compare("1.0.0-beta", "1.0.0-beta.2"), semver.compare("1.0.0-beta.2", "1.0.0-beta.11"), semver.compare("1.0.0-beta.11", "1.0.0-rc.1"), semver.compare("1.0.0-rc.1", "1.0.0"), semver.compare("1.0.0+99", "1.0.0")]'),
    [[-1, -1, -1, -1, -1, -1, -1, 0]],
  );
});

test('compare: invalid operand is a builtin error naming the operand', () => {
  assert.throws(
    () => rego({ query: 'x := semver.compare("1.2.3", "1.02.3")', strict: true }),
    /semver\.compare: operand 2: string "1\.02\.3" is not a valid SemVer/,
  );
  assert.deepEqual(bound('x := semver.compare("1", "1.0.0")'), []);
});
