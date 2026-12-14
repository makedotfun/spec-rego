// L017-else: `else` chains on complete rules and functions (DESIGN.md
// "Rules and documents"). A branch answers when it gives a value; a false
// value answers, an undefined head does not, and a bound output argument
// refuses a function's head value and lets the chain go on.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (modules, query, extra = {}) => rego({ modules, query, ...extra });
const bound = (text, value) =>
  `[{"bindings":{"x":${value}},"expressions":[{"text":${JSON.stringify(text)},"value":true}]}]`;

test('a chain answers with its first branch that gives a value', () => {
  const chain = ['package test\np := 1 if { false } else := 2 if { false } else := 3'];
  assert.equal(run(chain, 'data.test.p = x'), bound('data.test.p = x', '3'));
  const first = ['package test\np := 1 if { true } else := 2 if { true } else := 3'];
  assert.equal(run(first, 'data.test.p = x'), bound('data.test.p = x', '1'));
  const none = ['package test\np := 1 if { false } else := 2 if { false }'];
  assert.equal(run(none, 'data.test.p = x'), '[]');
});

test('false, zero and null are values; an undefined head is not', () => {
  const falsy = ['package test\np := false if { true } else := 1\nq := 0 if { true } else := 1\nr := null if { true } else := 1'];
  assert.equal(run(falsy, 'x := [data.test.p, data.test.q, data.test.r]'),
    bound('x := [data.test.p, data.test.q, data.test.r]', '[false,0,null]'));
  const undef = ['package test\np := input.x if { true } else := 1'];
  assert.equal(run(undef, 'data.test.p = x'), bound('data.test.p = x', '1'));
  assert.equal(run(undef, 'data.test.p = x', { input: '{"x": 7}' }), bound('data.test.p = x', '7'));
  const elseUndef = ['package test\np if { false } else := input.x if { true } else := 2'];
  assert.equal(run(elseUndef, 'data.test.p = x'), bound('data.test.p = x', '2'));
});

test('definitions and branches that disagree are the conflict error, by branch line', () => {
  const clash = ['package test\np if {\n false\n}\n\nelse := true\n\np := false'];
  assert.throws(
    () => run(clash, 'data.test.p = x'),
    (err) => err.code === 'eval_conflict_error'
      && err.message === 'rule data.test.p produced conflicting values:\n'
        + '  true at module-0.rego:6\n  false at module-0.rego:8',
  );
  const multi = ['package test\nxs := {1, 2}\nq := false if { false } else := xs[_]'];
  assert.throws(
    () => run(multi, 'data.test.q = x'),
    (err) => err.code === 'eval_conflict_error' && err.message.includes('1 at module-0.rego:3'),
  );
});

test('a default stands behind the whole chain, and only there', () => {
  const undef = ['package test\ndefault p := 9\np := 1 if { false } else := 2 if { false }'];
  assert.equal(run(undef, 'data.test.p = x'), bound('data.test.p = x', '9'));
  const defined = ['package test\ndefault p := 9\np := 1 if { false } else := 2'];
  assert.equal(run(defined, 'data.test.p = x'), bound('data.test.p = x', '2'));
});

test('functions chain on their arguments, and a bound output refuses the head', () => {
  const fn = ['package test\nf(x) := "large" if { x > 100 } else := "small" if { x > 10 } else := "tiny"'];
  assert.equal(run(fn, 'x := [data.test.f(101), data.test.f(50), data.test.f(1)]'),
    bound('x := [data.test.f(101), data.test.f(50), data.test.f(1)]', '["large","small","tiny"]'));
  const out = ['package test\nf(x) := 1 if { x == 1 } else := 2'];
  assert.equal(run(out, 'data.test.f(1, 2)'),
    '[{"expressions":[{"text":"data.test.f(1, 2)","value":true}]}]');
  assert.equal(run(out, 'data.test.f(1, 3)'), '[]');
  assert.equal(run(out, 'data.test.f(1) = 2'), '[]');
  const pattern = ['package test\nf(x) := [1, 2] if { true } else := [3, x]'];
  assert.equal(run(pattern, 'data.test.f(9, [3, y])'),
    '[{"bindings":{"y":9},"expressions":[{"text":"data.test.f(9, [3, y])","value":true}]}]');
});

test('else is refused where OPA refuses it', () => {
  for (const mod of [
    'package test\np contains 1 if { true } else contains 2',
    'package test\np := false else := 1',
    'package test\ndefault p := 1 else := 2',
  ]) {
    assert.throws(() => run([mod], 'data.test.p = x'), (err) => err.code === 'rego_parse_error');
  }
});
