// L081-semver: semver.is_valid, semver.compare (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const value = (expr) => JSON.parse(rego({ modules: [], query: `x := ${expr}` }))[0].bindings.x;

test('validity', () => {
  assert.equal(value('semver.is_valid("1.2.3-alpha.1+build")'), true);
  assert.equal(value('semver.is_valid("01.2.3")'), false);
  assert.equal(value('semver.is_valid(1)'), false);
});

test('comparison, prerelease before release, build ignored', () => {
  assert.equal(value('semver.compare("1.0.0-alpha", "1.0.0")'), -1);
  assert.equal(value('semver.compare("1.0.0+01", "1.0.0+2")'), 0);
  assert.equal(value('semver.compare("2.0.0", "1.9.9")'), 1);
});
