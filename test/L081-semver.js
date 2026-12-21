// L081-semver: semver.is_valid and semver.compare.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const value = (query) => JSON.parse(rego({ query }))[0].expressions[0].value;

test('semver.is_valid accepts semantic versions and rejects malformed versions', () => {
  assert.equal(value('semver.is_valid("v1.2.3-alpha.1+build.7")'), true);
  assert.equal(value('semver.is_valid("1.2")'), false);
  assert.equal(value('semver.is_valid("1.02.3")'), false);
});

test('semver.compare orders core and prerelease identifiers, ignoring build metadata', () => {
  assert.equal(value('semver.compare("1.0.0", "2.0.0")'), -1);
  assert.equal(value('semver.compare("1.0.0-rc.2", "1.0.0-rc.10")'), -1);
  assert.equal(value('semver.compare("1.0.0+a", "1.0.0+b")'), 0);
});
