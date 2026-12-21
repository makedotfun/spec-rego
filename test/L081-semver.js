// L081-semver: semver.is_valid, semver.compare (DESIGN.md "Leaves").
// Expected outcomes match OPA v1.23.0: strict SemVer 2.0.0 parsing, item 11
// precedence, build metadata ignored.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { rego } from '../src/index.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const EXAMPLES = JSON.parse(readFileSync(join(HERE, '..', 'examples', 'L081-semver.json'), 'utf8'));

const value = (query, opts = {}) => JSON.parse(rego({ query, ...opts }))[0].expressions[0].value;
const valid = (text) => value(`semver.is_valid(${JSON.stringify(text)})`);
const compare = (a, b) => value(`semver.compare(${JSON.stringify(a)}, ${JSON.stringify(b)})`);

test('all examples/L081-semver.json cases pass (24 OPA conformance cases)', () => {
  assert.equal(EXAMPLES.length, 24);
  for (const c of EXAMPLES) {
    const opts = { modules: c.modules ?? [], query: c.query, strict: c.strict === true };
    if (c.data !== undefined) opts.data = c.data;
    if (c.input !== undefined) opts.input = c.input;
    if (c.expect.error !== undefined) {
      assert.throws(() => rego(opts), (err) => {
        assert.equal(err.code, c.expect.error.code);
        assert.ok(err.message.includes(c.expect.error.contains), err.message);
        return true;
      });
    } else {
      assert.deepEqual(JSON.parse(rego(opts)).map((r) => r.bindings), c.expect.result, c.id);
    }
  }
});

test('is_valid: strict form only, non-strings are false', () => {
  for (const text of ['0.0.0', '1.2.3', '1.2.3-alpha.1', '1.2.3+build.01', '1.2.3-rc.1+build-2']) {
    assert.equal(valid(text), true, text);
  }
  for (const text of ['v1.2.3', '1.2', '1.2.3.4', '01.2.3', '1.2.3-01', '1.2.3-', '1.2.3+', '1.2.3-a..b', '1.2.3-a_b', '']) {
    assert.equal(valid(text), false, text);
  }
  assert.equal(value('semver.is_valid(1)'), false);
  assert.equal(value('semver.is_valid(null)'), false);
  assert.equal(value('semver.is_valid(["1.2.3"])'), false);
});

test('compare: item 11 precedence, build metadata ignored', () => {
  const order = [
    '1.0.0-alpha', '1.0.0-alpha.1', '1.0.0-alpha.beta', '1.0.0-beta',
    '1.0.0-beta.2', '1.0.0-beta.11', '1.0.0-rc.1', '1.0.0',
  ];
  for (let i = 0; i + 1 < order.length; i++) {
    assert.equal(compare(order[i], order[i + 1]), -1, `${order[i]} < ${order[i + 1]}`);
    assert.equal(compare(order[i + 1], order[i]), 1);
  }
  assert.equal(compare('1.2.3+build', '1.2.3'), 0);
  assert.equal(compare('2.0.0', '10.0.0'), -1);
  assert.equal(compare('1.0.0-1', '1.0.0-alpha'), -1);
});

test('compare: invalid operands throw eval_builtin_error naming the operand', () => {
  for (const [query, message] of [
    ['semver.compare("1", "1.0.0")', 'semver.compare: operand 1: string "1" is not a valid SemVer'],
    ['semver.compare("1.0.0", "v1.0.0")', 'semver.compare: operand 2: string "v1.0.0" is not a valid SemVer'],
  ]) {
    assert.throws(() => rego({ query, strict: true }), (err) => {
      assert.equal(err.code, 'eval_builtin_error');
      assert.equal(err.message, message);
      return true;
    });
    assert.equal(rego({ query }), '[]');
  }
});
