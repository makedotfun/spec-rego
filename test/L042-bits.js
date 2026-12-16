import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, extra = {}) => rego({ query, ...extra });

test('bits.and', () => {
  assert.ok(run('bits.and(3, 1)').includes('"value":1'));
});

test('bits.lsh', () => {
  assert.ok(run('bits.lsh(1, 3)').includes('"value":8'));
});
