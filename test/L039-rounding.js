import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, extra = {}) => rego({ query, ...extra });

test('abs', () => {
  assert.ok(run('abs(1.5)').includes('"value":1.5'));
  assert.ok(run('abs(-1.5)').includes('"value":1.5'));
});

test('ceil', () => {
  assert.ok(run('ceil(1.1)').includes('"value":2'));
});

test('floor', () => {
  assert.ok(run('floor(1.9)').includes('"value":1'));
});

test('round', () => {
  assert.ok(run('round(1.5)').includes('"value":2'));
});
