// L022-some: declared locals, their scope and declaration errors.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (modules, query, extra = {}) => rego({ modules, query, ...extra });

test('a declared local is bound by unification and by iteration', () => {
  const modules = ['package test\np contains x if { some x; x = input.a[_] }'];
  assert.equal(run(modules, 'data.test.p = y', { input: '{"a":[1,2]}' }),
    '[{"bindings":{"y":[1,2]},"expressions":[{"text":"data.test.p = y","value":true}]}]');
  assert.equal(run([], 'some x, y; x = 1; y = 2'),
    '[{"bindings":{"x":1,"y":2},"expressions":[{"text":"some x, y","value":true},'
    + '{"text":"x = 1","value":true},{"text":"y = 2","value":true}]}]');
});

test('some … in still reads and iterates', () => {
  assert.equal(run([], 'some x in [1, 2]; x > 1'),
    '[{"bindings":{"x":2},"expressions":[{"text":"some x in [1, 2]","value":true},'
    + '{"text":"x > 1","value":true}]}]');
});

test('declaration errors are OPA compile errors', () => {
  assert.throws(() => run([], 'some x; x := 1'),
    (err) => err.code === 'rego_compile_error' && err.message.includes('var x declared above'));
  assert.throws(() => run(['package test\np if { some x }'], 'data.test.p = y'),
    (err) => err.code === 'rego_compile_error' && err.message.includes('declared var x unused'));
});
