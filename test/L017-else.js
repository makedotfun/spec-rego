// L017-else: `else` chains on complete rules and functions (DESIGN.md "Rules and documents").
// The first branch that gives a value gives the definition's value; a branch whose body never
// holds or whose head is undefined falls through, and a defined false does not.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (modules, query, extra = {}) => rego({ modules, query, ...extra });
const bound = (query, value) =>
  `[{"bindings":{"x":${value}},"expressions":[{"text":${JSON.stringify(query)},"value":true}]}]`;

test('a chain tries its branches in order, and a defined false stops it', () => {
  const triple = ['package ex\ntriple if { false } else if { false } else := "hello"'];
  assert.equal(run(triple, 'data.ex.triple = x'), bound('data.ex.triple = x', '"hello"'));
  const first = ['package ex\np := false if { true } else := true'];
  assert.equal(run(first, 'data.ex.p = x'), bound('data.ex.p = x', 'false'));
  const noValue = ['package ex\np := 1 if { false } else if { true }'];
  assert.equal(run(noValue, 'data.ex.p = x'), bound('data.ex.p = x', 'true'));
  const undefHead = ['package ex\np := input.x if { true } else := 2 if { false } else := 3'];
  assert.equal(run(undefHead, 'data.ex.p = x'), bound('data.ex.p = x', '3'));
  const roots = ['package ex\np if { false } else := 2 if { true } else := 3\np := 2'];
  assert.equal(run(roots, 'data.ex.p = x'), bound('data.ex.p = x', '2'));
});

test('a function chain sees the matched arguments, and only a matched call reaches it', () => {
  const fn = ['package ex\nf(x, y) := "large" if { x > 100 } else := "small" if { y = true } else := "medium"'];
  assert.equal(run(fn, 'data.ex.f(101, true) = x'), bound('data.ex.f(101, true) = x', '"large"'));
  assert.equal(run(fn, 'data.ex.f(100, true) = x'), bound('data.ex.f(100, true) = x', '"small"'));
  assert.equal(run(fn, 'data.ex.f(100, false) = x'), bound('data.ex.f(100, false) = x', '"medium"'));
  const pattern = ['package ex\nf([x, 1]) := x if { x > 10 } else := x + 100'];
  assert.equal(run(pattern, 'data.ex.f([5, 1]) = x'), bound('data.ex.f([5, 1]) = x', '105'));
  assert.equal(run(pattern, 'data.ex.f([5, 2]) = x'), '[]');
  assert.equal(
    run(fn, 'data.ex.f(100, false, y)'),
    '[{"bindings":{"y":"medium"},"expressions":[{"text":"data.ex.f(100, false, y)","value":true}]}]',
  );
});

test('conflicting definitions name the else line each value came from', () => {
  const clash = ['package ex\n\nq if {\n\tfalse\n}\n\nelse := true\n\nq if {\n\tfalse\n}\n\nelse := false\n'];
  assert.throws(
    () => run(clash, 'data.ex.q = x'),
    (err) => err.code === 'eval_conflict_error' && err.message
      === 'rule data.ex.q produced conflicting values:\n  true at module-0.rego:7\n  false at module-0.rego:13',
  );
  const fnClash = ['package ex\nq(_) if { false } else := true\nq(_) if { false } else := false'];
  assert.throws(
    () => run(fnClash, 'data.ex.q(1) = x'),
    (err) => err.code === 'eval_conflict_error' && err.message
      === 'function data.ex.q produced conflicting values for the same inputs:'
        + '\n  true at module-0.rego:2\n  false at module-0.rego:3',
  );
});

test('the default stands behind a chain that gives nothing', () => {
  const complete = ['package ex\ndefault p := 9\np := 1 if { false } else := 2 if { false }'];
  assert.equal(run(complete, 'data.ex.p = x'), bound('data.ex.p = x', '9'));
  const fn = ['package ex\ndefault f(x) := 9\nf(x) := 1 if { x == 1 } else := 2 if { x == 2 }'];
  assert.equal(run(fn, 'data.ex.f(3) = x'), bound('data.ex.f(3) = x', '9'));
  assert.equal(run(fn, 'data.ex.f(2) = x'), bound('data.ex.f(2) = x', '2'));
});

test('a builtin error makes its branch undefined, and strict it is the answer', () => {
  const modules = ['package ex\np := 1 / 0 if { true } else := 2'];
  assert.equal(run(modules, 'data.ex.p = x'), bound('data.ex.p = x', '2'));
  assert.throws(
    () => run(modules, 'data.ex.p = x', { strict: true }),
    (err) => err.code === 'eval_builtin_error' && err.message === 'div: divide by zero',
  );
});
