// L017-else: `else` chains on complete rules and functions (DESIGN.md "Rules and documents"). The first
// branch whose body holds answers, however deep the chain runs; a function chain reads the argument
// bindings; deep answers still conflict with a differing definition.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (modules, query, extra = {}) => rego({ modules, query, ...extra });
const value = (text, v) => `[{"expressions":[{"text":${JSON.stringify(text)},"value":${v}}]}]`;

test('a complete chain answers at the first branch whose body holds', () => {
  const modules = ['package test\np := 1 if { input.x } else := 2 if { input.y } else := 3'];
  assert.equal(run(modules, 'data.test.p', { input: '{"x":true}' }), value('data.test.p', '1'));
  assert.equal(run(modules, 'data.test.p', { input: '{"y":true}' }), value('data.test.p', '2'));
  assert.equal(run(modules, 'data.test.p', { input: '{}' }), value('data.test.p', '3'));
  const nested = ['package test\nq if { data.test.p == 3 }\np := 1 if { false } else := 2 if { false } else := 3'];
  assert.equal(run(nested, 'data.test.q'), value('data.test.q', 'true'));
});

test('a function chain reads the argument bindings', () => {
  const modules = ['package test\nf(x, y) := "large" if { x > 100 } else := "small" if { y } else := "medium"'];
  assert.equal(run(modules, 'x := data.test.f(101, true)'), '[{"bindings":{"x":"large"},"expressions":[{"text":"x := data.test.f(101, true)","value":true}]}]');
  assert.equal(run(modules, 'x := data.test.f(100, true)'), '[{"bindings":{"x":"small"},"expressions":[{"text":"x := data.test.f(100, true)","value":true}]}]');
  assert.equal(run(modules, 'x := data.test.f(100, false)'), '[{"bindings":{"x":"medium"},"expressions":[{"text":"x := data.test.f(100, false)","value":true}]}]');
});

test('a deep answer conflicts with a differing definition', () => {
  const modules = ['package test\np := 1 if { false } else := 2 if { false } else := 3\np := 4 if { false } else := 5 if { false } else := 6'];
  assert.throws(
    () => run(modules, 'data.test.p'),
    (err) => err.code === 'eval_conflict_error'
      && err.message === 'rule data.test.p produced conflicting values:\n  3 at module-0.rego:2\n  6 at module-0.rego:3',
  );
});
