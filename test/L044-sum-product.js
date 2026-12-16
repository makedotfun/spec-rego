import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, extra = {}) => rego({ query, ...extra });

test('sum', () => {
  assert.ok(run('sum([1, 2, 3])').includes('"value":6'));
});

test('product', () => {
  assert.ok(run('product([2, 3, 4])').includes('"value":24'));
});
