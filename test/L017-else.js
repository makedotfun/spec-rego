// L017-else: `else` chains on complete rules and functions (DESIGN.md "Rules and documents").
// The first answering branch wins; a branch that gives nothing — body does not hold, head
// value undefined, or a builtin's failure set aside — hands over to the next; a conflict
// error names the else branch's line, as OPA does.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (modules, query, extra = {}) => rego({ modules, query, ...extra });
const bound = (text, value) =>
  `[{"bindings":{"x":${value}},"expressions":[{"text":${JSON.stringify(text)},"value":true}]}]`;

test('a single else answers when the head does not, and never when it does', () => {
  const modules = ['package ex\n\nbool if {\n\tfalse\n} else := true'];
  assert.equal(run(modules, 'data.ex.bool = x', { data: '{}' }), bound('data.ex.bool = x', 'true'));
  const noop = ['package ex\n\nno_op if {\n\ttrue\n} else := false'];
  assert.equal(run(noop, 'data.ex.no_op = x', { data: '{}' }), bound('data.ex.no_op = x', 'true'));
  const held = ['package ex\n\nkept := false if {\n\ttrue\n} else := true'];
  assert.equal(run(held, 'data.ex.kept = x', { data: '{}' }), bound('data.ex.kept = x', 'false'));
});

test('a chain is walked branch by branch, first answer wins', () => {
  const triple = ['package ex\n\ntriple if {\n\tfalse\n} else if {\n\tfalse\n} else := "hello"'];
  assert.equal(run(triple, 'data.ex.triple = x', { data: '{}' }), bound('data.ex.triple = x', '"hello"'));
  const four = ['package ex\n\np if {\n\tfalse\n} else if {\n\tfalse\n} else if {\n\tfalse\n} else := 4'];
  assert.equal(run(four, 'data.ex.p = x', { data: '{}' }), bound('data.ex.p = x', '4'));
  const first = ['package ex\n\nmultiple_defined := false if {\n\tfalse\n} else if {\n\ttrue\n} else := false'];
  assert.equal(run(first, 'data.ex.multiple_defined = x', { data: '{}' }), bound('data.ex.multiple_defined = x', 'true'));
  const mid = ['package ex\n\np if {\n\tfalse\n} else if {\n\ttrue\n} else := 9'];
  assert.equal(run(mid, 'data.ex.p = x', { data: '{}' }), bound('data.ex.p = x', 'true'));
});

test('a body that holds with an undefined head value still falls through', () => {
  const modules = ['package t\np := input.x if {true} else := 2'];
  assert.equal(run(modules, 'data.t.p = x'), bound('data.t.p = x', '2'));
  const next = ['package t\np if {false} else := input.x if {true} else := 3'];
  assert.equal(run(next, 'data.t.p = x'), bound('data.t.p = x', '3'));
  const exhausted = ['package t\np if {false} else := input.x'];
  assert.equal(run(exhausted, 'data.t.p = x'), '[]');
});

test('a builtin failure set aside falls through, strict stops the query', () => {
  const head = ['package t\np := 1 if {x := 1/0} else := 2'];
  assert.equal(run(head, 'data.t.p = x'), bound('data.t.p = x', '2'));
  assert.throws(
    () => run(head, 'data.t.p = x', { strict: true }),
    (err) => err.code === 'eval_builtin_error' && err.message === 'div: divide by zero',
  );
  const value = ['package t\np := 1/0 if {true} else := 2'];
  assert.equal(run(value, 'data.t.p = x'), bound('data.t.p = x', '2'));
  const elseBody = ['package t\np if {false} else := 1 if {x := 1/0} else := 3'];
  assert.equal(run(elseBody, 'data.t.p = x'), bound('data.t.p = x', '3'));
  const elseValue = ['package t\np if {false} else := 1/0 if {true} else := 3'];
  assert.equal(run(elseValue, 'data.t.p = x'), bound('data.t.p = x', '3'));
  const last = ['package t\np if {false} else := 1/0'];
  assert.equal(run(last, 'data.t.p = x'), '[]');
  assert.throws(
    () => run(last, 'data.t.p = x', { strict: true }),
    (err) => err.code === 'eval_builtin_error',
  );
});

test('an exhausted chain leaves the rule undefined, or its default', () => {
  const dflt = ['package t\ndefault p := 0\np if {false} else if {false}'];
  assert.equal(run(dflt, 'data.t.p = x'), bound('data.t.p = x', '0'));
  const answered = ['package t\ndefault p := 0\np if {false} else := 1'];
  assert.equal(run(answered, 'data.t.p = x'), bound('data.t.p = x', '1'));
});

test('else chains on functions, with arguments and the output argument', () => {
  const fn = ['package ex\n\nfn(x, y) := "large" if {\n\tx > 100\n} else := "small" if {\n\ty = true\n} else := "medium"'];
  assert.equal(run(fn, 'x := data.ex.fn(101, true)', { data: '{}' }), bound('x := data.ex.fn(101, true)', '"large"'));
  assert.equal(run(fn, 'x := data.ex.fn(100, true)', { data: '{}' }), bound('x := data.ex.fn(100, true)', '"small"'));
  assert.equal(run(fn, 'x := data.ex.fn(100, false)', { data: '{}' }), bound('x := data.ex.fn(100, false)', '"medium"'));
  assert.equal(run(fn, 'data.ex.fn(100, false, y)', { data: '{}' }), '[{"bindings":{"y":"medium"},"expressions":[{"text":"data.ex.fn(100, false, y)","value":true}]}]');
  const undef = ['package t\nf(x) := input.y if {true} else := 2'];
  assert.equal(run(undef, 'data.t.f(0) = x'), bound('data.t.f(0) = x', '2'));
  const builtin = ['package t\nf(x) := 1 if {y := 1/0} else := 2'];
  assert.equal(run(builtin, 'data.t.f(0) = x'), bound('data.t.f(0) = x', '2'));
});

test('a conflict error names the else branch that gave the value', () => {
  const complete = ['package ex\n\nconflict_1 if {\n\tfalse\n} else := true\n\nconflict_1 := false\n'];
  assert.throws(
    () => run(complete, 'data.ex.conflict_1 = x', { data: '{}' }),
    (err) => err.code === 'eval_conflict_error'
      && err.message === 'rule data.ex.conflict_1 produced conflicting values:\n  true at module-0.rego:5\n  false at module-0.rego:7',
  );
  const two = ['package ex\n\nconflict_2 if {\n\tfalse\n}\n\nelse := false\n\nconflict_2 if {\n\tfalse\n}\n\nelse := true\n'];
  assert.throws(
    () => run(two, 'data.ex.conflict_2 = x'),
    (err) => err.code === 'eval_conflict_error'
      && err.message === 'rule data.ex.conflict_2 produced conflicting values:\n  false at module-0.rego:7\n  true at module-0.rego:13',
  );
  const fn = ['package t\nf(x) := 1 if {false} else := 2\nf(x) := 3'];
  assert.throws(
    () => run(fn, 'data.t.f(0) = x'),
    (err) => err.code === 'eval_conflict_error'
      && err.message === 'function data.t.f produced conflicting values for the same inputs:\n  2 at module-0.rego:2\n  3 at module-0.rego:3',
  );
  const early = ['package test\n\np if {\n\tq\n}\n\nxs := {1, 2}\n\nq := false if {\n\tfalse\n} else := xs[_]\n'];
  assert.throws(
    () => run(early, 'data.test.p = x'),
    (err) => err.code === 'eval_conflict_error'
      && err.message === 'rule data.test.q produced conflicting values:\n  1 at module-0.rego:11\n  2 at module-0.rego:11',
  );
});

test('a nested conflict through an else chain still reports the inner rule', () => {
  const modules = ['package generated\n\np if {\n\tdata.generated.q\n}\n\nq if {\n\tfalse\n}\n\nelse := true\n\nq if {\n\tfalse\n}\n\nelse := false\n'];
  assert.throws(
    () => run(modules, 'data.generated.p = x'),
    (err) => err.code === 'eval_conflict_error'
      && err.message === 'rule data.generated.q produced conflicting values:\n  true at module-0.rego:11\n  false at module-0.rego:17',
  );
});

test('keywords as rule heads and in bodies, with else bodies', () => {
  for (const kw of ['as', 'contains', 'default', 'else', 'every', 'false', 'if', 'import', 'in', 'not', 'null', 'package', 'some', 'true', 'with']) {
    const modules = [`package test\n\np if {\n  ${kw}.foo == 3\n  foo.${kw} == 6\n}\n\n${kw}.foo := 1 if {\n  input.x == 1\n} else := 2 if {\n  input.x == 2\n} else := 3\n\nfoo.${kw} := 4 if {\n  input.x == 1\n} else := 5 if {\n  input.x == 2\n} else := 6\n`];
    assert.equal(run(modules, 'data.test.p = x', { input: '{"x":3}' }), bound('data.test.p = x', 'true'), kw);
  }
});

test('an else rule after a rule without a body is a new rule, not a chain', () => {
  const modules = ['package t\np := 1\nelse.foo := 3'];
  assert.equal(run(modules, 'data.t.else.foo = x'), bound('data.t.else.foo = x', '3'));
  assert.equal(run(modules, 'data.t.p = x'), bound('data.t.p = x', '1'));
});

test('an else value may be any term, including one built in its body', () => {
  const modules = ['package ex\n\nvars if {\n\tfalse\n} else := ["hello", x] if {\n\tdata.b.v2 = x\n}\n'];
  const data = '{"a":["1","2","3","4"],"b":{"v1":"hello","v2":"goodbye"}}';
  assert.equal(
    run(modules, 'data.ex.vars = x', { data }),
    bound('data.ex.vars = x', '["hello","goodbye"]'),
  );
  const eq = ['package t\np = 1 if {false} else = 2'];
  assert.equal(run(eq, 'data.t.p = x'), bound('data.t.p = x', '2'));
});
