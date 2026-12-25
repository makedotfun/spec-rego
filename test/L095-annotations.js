// L095-annotations: METADATA comment blocks: their YAML, scopes and placement, the annotation errors.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

test('a rule annotation does not change how the rule evaluates', () => {
  const module = [
    '# METADATA',
    '# title: test',
    'package test',
    '',
    '# METADATA',
    '# description: p is one',
    'p := 1',
    '',
  ].join('\n');
  assert.equal(
    rego({ modules: [module], query: 'data.test.p = x' }),
    '[{"bindings":{"x":1},"expressions":[{"text":"data.test.p = x","value":true}]}]',
  );
});

test('an invalid annotation scope is a compile error', () => {
  const module = ['# METADATA', '# scope: nowhere', 'package test', '', 'p := 1', ''].join('\n');
  assert.throws(
    () => rego({ modules: [module], query: 'data.test.p' }),
    (err) => err.code === 'rego_compile_error' && /annotation scope/.test(err.message),
  );
});

test('METADATA parsing handles titles, descriptions, lists and nested mappings', () => {
  const module = [
    '# METADATA',
    '# title: Nested',
    '# description: A description',
    '# custom:',
    '#   level: 2',
    '#   tags:',
    '#   - one',
    '#   - two',
    'package test',
    '',
    'p := x if {',
    '\tx := rego.metadata.chain()',
    '}',
    '',
  ].join('\n');
  const result = JSON.parse(rego({ modules: [module], query: 'data.test.p = x' }));
  const chain = result[0].bindings.x;
  assert.deepEqual(chain[0], { path: ['test', 'p'] });
  assert.deepEqual(chain[1].annotations, {
    scope: 'package',
    title: 'Nested',
    description: 'A description',
    custom: { level: 2, tags: ['one', 'two'] },
  });
});
