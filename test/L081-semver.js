import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const value = query => JSON.parse(rego({ query }))[0].bindings.x;
const valid = version => value('x := semver.is_valid(' + JSON.stringify(version) + ')');
const compare = (a, b) => value('x := semver.compare(' + JSON.stringify(a) + ',' + JSON.stringify(b) + ')');

test('matches the public OPA conformance examples', () => {
  const examples = JSON.parse(readFileSync(new URL('../examples/L081-semver.json', import.meta.url)));
  for (const example of examples) {
    const { query, modules, data, input, strict } = example;
    if (example.expect.error) {
      const { code, contains } = example.expect.error;
      assert.throws(() => rego({ query, modules, data, input, strict }),
        error => error.code === code && error.message.includes(contains), example.note);
      continue;
    }
    const outcomes = JSON.parse(rego({ query, modules, data, input, strict }))
      .map(row => row.bindings);
    assert.deepEqual(outcomes, example.expect.result, example.note);
  }
});

test('validates numeric limits, metadata and the optional lowercase v', () => {
  for (const v of ['v1.2.3', '0.0.0', '1.2.3+000', '9223372036854775807.0.0']) {
    assert.equal(valid(v), true, v);
  }
  for (const v of ['V1.2.3', '1.2.3\n', '1.2.3-01', '1.2.3+', '1.2', '9223372036854775808.0.0', 3, null]) {
    assert.equal(valid(v), false, String(v));
  }
});

test('orders prereleases and ignores build metadata', () => {
  const versions = ['1.0.0-alpha', '1.0.0-alpha.1', '1.0.0-alpha.beta', '1.0.0-beta',
    '1.0.0-beta.2', '1.0.0-beta.11', '1.0.0-rc.1', '1.0.0'];
  for (let i = 1; i < versions.length; i++) {
    assert.equal(compare(versions[i - 1], versions[i]), -1);
    assert.equal(compare(versions[i], versions[i - 1]), 1);
  }
  assert.equal(compare('v1.0.0+local', '1.0.0+release'), 0);
  assert.equal(compare('9007199254740992.0.0', '9007199254740993.0.0'), -1);
});

test('invalid comparison is undefined by default and throws in strict mode', () => {
  const query = 'x := semver.compare("invalid", "1.0.0")';
  assert.deepEqual(JSON.parse(rego({ query })), []);
  assert.throws(() => rego({ query, strict: true }), {
    code: 'eval_builtin_error',
    message: 'semver.compare: operand 1: string "invalid" is not a valid SemVer',
  });
});
