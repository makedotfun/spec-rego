// L022-some: declared locals, and a local bound by the ref that mentions it.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (modules, query, extra = {}) => rego({ modules, query, ...extra });

test('a declaration binds nothing itself; later literals bind the local', () => {
  const mod = ['package t\np := [x, y] if { some x, y; x = 1; y = 2 }'];
  assert.equal(
    run(mod, 'data.t.p = x'),
    '[{"bindings":{"x":[1,2]},"expressions":[{"text":"data.t.p = x","value":true}]}]',
  );
});

test('some foo; foo == input.foos[foo] iterates the ref keys', () => {
  const mod = ['package t\np := foo if { some foo; foo == input.foos[foo] }'];
  assert.equal(
    run(mod, 'data.t.p = x', { input: '{"foos":[2,1,0]}' }),
    '[{"bindings":{"x":1},"expressions":[{"text":"data.t.p = x","value":true}]}]',
  );
  assert.equal(run(mod, 'data.t.p = x', { input: '{"foos":["foo"]}' }), '[]');
});

test('some x in xs is still membership iteration', () => {
  const mod = ['package t\np := x if { some x in [1, 2]; x == 2 }'];
  assert.equal(
    run(mod, 'data.t.p = x'),
    '[{"bindings":{"x":2},"expressions":[{"text":"data.t.p = x","value":true}]}]',
  );
});
