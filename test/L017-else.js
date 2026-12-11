// L017-else: `else` chains on complete rules and functions (DESIGN.md "Rules and documents"). Expected
// outcomes are OPA v1.23.0's: a definition that gives no value falls to its else branch, and a branch that
// gives none falls to the next; a function call's output argument refuses the values it cannot take, and a
// refused value is no value at all.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (modules, query, extra = {}) => rego({ modules, query, ...extra });
const row = (query, x) => `[{"bindings":{"x":${x}},"expressions":[{"text":${JSON.stringify(query)},"value":true}]}]`;

test('a complete rule falls through its chain', () => {
  const mod = ['package test\n\np := 1 if { input.a } else := 2 if { input.b } else := 3 if { true }\n'];
  assert.equal(run(mod, 'data.test.p = x', { input: '{"a": true}' }), row('data.test.p = x', '1'));
  assert.equal(run(mod, 'data.test.p = x', { input: '{"b": true}' }), row('data.test.p = x', '2'));
  assert.equal(run(mod, 'data.test.p = x', { input: '{}' }), row('data.test.p = x', '3'));
  const triple = ['package ex\n\ntriple if {\n\tfalse\n} else if {\n\tfalse\n} else := "hello"\n'];
  assert.equal(run(triple, 'data.ex.triple = x'), row('data.ex.triple = x', '"hello"'));
});

test('an undefined head value falls to the else branch', () => {
  const mod = ['package test\n\np := input.y if { true } else := 1 if { true }\n'];
  assert.equal(run(mod, 'data.test.p = x', { input: '{}' }), row('data.test.p = x', '1'));
  assert.equal(run(mod, 'data.test.p = x', { input: '{"y": 5}' }), row('data.test.p = x', '5'));
  const nested = ['package test\n\np := 1 if { input.a } else := input.y if { true } else := 3 if { true }\n'];
  assert.equal(run(nested, 'data.test.p = x', { input: '{}' }), row('data.test.p = x', '3'));
});

test('a function falls through its chain', () => {
  const mod = ['package test\n\nf(x) := x + 1 if { x > 0 } else := 0 if { true }\n'];
  assert.equal(run(mod, 'data.test.f(1) = x'), row('data.test.f(1) = x', '2'));
  assert.equal(run(mod, 'data.test.f(-1) = x'), row('data.test.f(-1) = x', '0'));
  const deep = ['package test\n\nf(x) := 1 if { input.a } else := 2 if { input.b } else := 3 if { true }\n'];
  assert.equal(run(deep, 'data.test.f(1) = x', { input: '{}' }), row('data.test.f(1) = x', '3'));
});

test('an output argument refuses values it cannot take', () => {
  const mod = ['package test\n\nf(x) := 1 if { true } else := 2 if { true }\n'];
  assert.equal(run(mod, 'data.test.f(1, 2)'),
    '[{"expressions":[{"text":"data.test.f(1, 2)","value":true}]}]');
  assert.equal(run(mod, 'data.test.f(1, 1)'),
    '[{"expressions":[{"text":"data.test.f(1, 1)","value":true}]}]');
  assert.equal(run(mod, 'data.test.f(1, 3)'), '[]');
  const patterned = ['package test\n\nf(x) := [1, 2] if { true } else := [3, 4] if { true }\n'];
  assert.equal(run(patterned, 'data.test.f(0, [3, y])'),
    '[{"bindings":{"y":4},"expressions":[{"text":"data.test.f(0, [3, y])","value":true}]}]');
  const second = ['package test\n\nf(x) := 1 if { true } else := 2 if { true }\n\nf(x) := 3 if { true }\n'];
  assert.equal(run(second, 'data.test.f(0, 2)'),
    '[{"expressions":[{"text":"data.test.f(0, 2)","value":true}]}]');
});

test('a conflict names the branch that gave each value', () => {
  const mod = ['package ex\n\nconflict_1 if {\n\tfalse\n} else := true\n\nconflict_1 := false\n'];
  assert.throws(() => run(mod, 'data.ex.conflict_1 = x'), (err) => {
    assert.equal(err.code, 'eval_conflict_error');
    assert.match(err.message, /rule data\.ex\.conflict_1 produced conflicting values/);
    assert.match(err.message, /true at module-0\.rego:5/);
    assert.match(err.message, /false at module-0\.rego:7/);
    return true;
  });
  const fn = ['package test\n\nq(_) if {\n\tfalse\n}\n\nelse := true\n\nq(_) if {\n\tfalse\n}\n\nelse := false\n'];
  assert.throws(() => run(fn, 'data.test.q(1) = x'), (err) => {
    assert.equal(err.code, 'eval_conflict_error');
    assert.match(err.message, /true at module-0\.rego:7/);
    assert.match(err.message, /false at module-0\.rego:13/);
    return true;
  });
});

test('a builtin error in a branch is undefined, not the answer', () => {
  const mod = ['package test\n\np := 1 if { 1 / 0 == 1 } else := 2 if { true }\n'];
  assert.equal(run(mod, 'data.test.p = x'), row('data.test.p = x', '2'));
  assert.throws(() => run(mod, 'data.test.p = x', { strict: true }),
    (err) => err.code === 'eval_builtin_error');
  const head = ['package test\n\np := 1 if { false } else := 1 / 0 if { true }\n'];
  assert.equal(run(head, 'data.test.p = x'), '[]');
});

test('a chain beside other definitions and a default', () => {
  const mod = ['package ex\n\nmultiple_roots if {\n\tfalse\n} else := 1 if {\n\tfalse\n} else := 2 if {\n\ttrue\n} else := 3\n\nmultiple_roots := 2\n\nmultiple_roots := 3 if {\n\tfalse\n} else := 2\n'];
  assert.equal(run(mod, 'data.ex.multiple_roots = x'), row('data.ex.multiple_roots = x', '2'));
  const dflt = ['package test\n\ndefault p := 9\n\np := 1 if { input.a } else := 2 if { input.b }\n'];
  assert.equal(run(dflt, 'data.test.p = x', { input: '{}' }), row('data.test.p = x', '9'));
  assert.equal(run(dflt, 'data.test.p = x', { input: '{"b": true}' }), row('data.test.p = x', '2'));
});
