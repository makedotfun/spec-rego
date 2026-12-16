import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, extra = {}) => rego({ query, ...extra });

test('numbers.range', () => {
  assert.ok(run('numbers.range(1, 3)').includes('[1,2,3]'));
});

test('numbers.range_step', () => {
  assert.ok(run('numbers.range_step(1, 5, 2)').includes('[1,3,5]'));
});
