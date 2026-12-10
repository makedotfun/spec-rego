import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { rego, RegoError } from '../src/index.js';

test('API loads and preserves errors before result formatting', () => {
  assert.throws(() => rego({ query: '01' }), RegoError);
  assert.throws(() => rego({ query: 'count(input)', input: '[]' }), { code: 'spec_rego_not_implemented' });
  assert.throws(() => rego({ query: 'mystery()' }), { name: 'InternalError' });
});
test('capture rewrite keeps scalar false, filters iterated false, and preserves null', () => {
  assert.equal(JSON.parse(rego({ query: 'false' }))[0].expressions[0].value, false);
  assert.equal(JSON.parse(rego({ query: 'null' }))[0].expressions[0].value, null);
  assert.equal(rego({ query: 'true; false' }), '[]');
  const rows = JSON.parse(rego({ query: 'input[i]', input: '[false,true,null]' }));
  assert.equal(rows.length, 2);
  assert.equal(rows[0].bindings.i, 1);
  assert.equal(rego({ query: 'input' }), '[]');
  assert.equal(JSON.parse(rego({ query: 'data.test', modules: ['package test'] }))[0].expressions[0].value !== undefined, true);
});
