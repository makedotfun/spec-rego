import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, extra = {}) => rego({ query, ...extra });

test('count over array', () => {
  assert.equal(run('count([1, 2, 3])'), '[{"expressions":[{"text":"count([1, 2, 3])","value":3}]}]');
  assert.equal(run('count([])'), '[{"expressions":[{"text":"count([])","value":0}]}]');
});

test('count over object', () => {
  assert.equal(run('count({"a": 1, "b": 2})'), '[{"expressions":[{"text":"count({\\"a\\": 1, \\"b\\": 2})","value":2}]}]');
  assert.equal(run('count({})'), '[{"expressions":[{"text":"count({})","value":0}]}]');
});

test('count over set', () => {
  assert.equal(run('count({1, 2})'), '[{"expressions":[{"text":"count({1, 2})","value":2}]}]');
  assert.equal(run('count(set())'), '[{"expressions":[{"text":"count(set())","value":0}]}]');
});

test('count over string', () => {
  assert.equal(run('count("abc")'), '[{"expressions":[{"text":"count(\\"abc\\")","value":3}]}]');
  assert.equal(run('count("")'), '[{"expressions":[{"text":"count(\\"\\")","value":0}]}]');
});

test('count type error', () => {
  assert.throws(() => run('count(1)'), (err) => {
    assert.ok(err.code === 'eval_type_error' || err.code === 'rego_type_error');
    return true;
  });
});
