import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, extra = {}) => rego({ query, ...extra });

test('to_number', () => {
  assert.ok(run('to_number("123")').includes('"value":123'));
});

test('format_int', () => {
  assert.ok(run('format_int(10, 16)').includes('"value":"a"'));
});
