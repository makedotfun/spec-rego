// L017-else: `else` chains on complete rules and functions (DESIGN.md "Rules and
// documents"). The first branch that gives a value answers; a silent body, an undefined
// head and a non-strict builtin error all move on to the next branch.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (modules, query, extra = {}) => rego({ modules, query, ...extra });
const bound = (text, value) =>
  `[{"bindings":{"x":${value}},"expressions":[{"text":${JSON.stringify(text)},"value":true}]}]`;

test('a complete rule walks the whole chain, first answering branch wins', () => {
  const chain = ['package test\np := 1 if { input.x == 1 } else := 2 if { input.x == 2 } else := 3'];
  assert.equal(run(chain, 'x := data.test.p', { input: '{"x":1}' }), bound('x := data.test.p', '1'));
  assert.equal(run(chain, 'x := data.test.p', { input: '{"x":2}' }), bound('x := data.test.p', '2'));
  assert.equal(run(chain, 'x := data.test.p', { input: '{"x":9}' }), bound('x := data.test.p', '3'));
  const silent = ['package test\np := 1 if { false } else := 2 if { false }'];
  assert.equal(run(silent, 'x := data.test.p'), '[]');
  const bool = ['package test\np if { false } else if { true }'];
  assert.equal(run(bool, 'x := data.test.p'), bound('x := data.test.p', 'true'));
});

test('an undefined head moves to the next branch, as a silent body does', () => {
  const head = ['package test\np := input.missing if { true } else := 3'];
  assert.equal(run(head, 'x := data.test.p', { input: '{}' }), bound('x := data.test.p', '3'));
  const fn = ['package test\nf(x) := input.missing if { x == 1 } else := 3'];
  assert.equal(run(fn, 'x := data.test.f(1)', { input: '{}' }), bound('x := data.test.f(1)', '3'));
});

test('a builtin error is silent unless strict, on rules and functions alike', () => {
  const rule = ['package test\np := 1 / 0 if { true } else := 3'];
  assert.equal(run(rule, 'x := data.test.p'), bound('x := data.test.p', '3'));
  assert.throws(() => run(rule, 'x := data.test.p', { strict: true }),
    (err) => err.code === 'eval_builtin_error');
  const fn = ['package test\nf(x) := 1 / 0 if { x == 1 } else := 3'];
  assert.equal(run(fn, 'x := data.test.f(1)'), bound('x := data.test.f(1)', '3'));
  assert.throws(() => run(fn, 'x := data.test.f(1)', { strict: true }),
    (err) => err.code === 'eval_builtin_error');
});

test('a function chain answers under the matched argument patterns', () => {
  const chain = ['package test\nf(1) := "one" if { false } else := "uno" if { false } else := "eins"'];
  assert.equal(run(chain, 'x := data.test.f(1)'), bound('x := data.test.f(1)', '"eins"'));
  assert.equal(run(chain, 'x := data.test.f(2)'), '[]');
});

test('several definitions, each with its chain, must still agree', () => {
  const agree = ['package test\np := 1 if { false } else := 2\np := 2 if { true }'];
  assert.equal(run(agree, 'x := data.test.p'), bound('x := data.test.p', '2'));
  const clash = ['package test\nq if {\n false\n} else := true\nq if {\n false\n} else := false'];
  assert.throws(() => run(clash, 'x := data.test.q'), (err) => err.code === 'eval_conflict_error'
    && err.message === 'rule data.test.q produced conflicting values:\n'
      + '  true at module-0.rego:4\n  false at module-0.rego:7');
});

test('the default answers only when the whole chain is silent', () => {
  const silent = ['package test\ndefault p := 9\np := 1 if { false } else := 2 if { false }'];
  assert.equal(run(silent, 'x := data.test.p'), bound('x := data.test.p', '9'));
  const hit = ['package test\ndefault p := 9\np := 1 if { false } else := 2'];
  assert.equal(run(hit, 'x := data.test.p'), bound('x := data.test.p', '2'));
});

test('a cycle through else rules is the recursion error', () => {
  const cycle = ['package test\np := data.test.q if { true } else := 1\n'
    + 'q := data.test.p if { true } else := 2'];
  assert.throws(() => run(cycle, 'x := data.test.p'), (err) => err.code === 'rego_recursion_error'
    && err.message === 'rule data.test.p is recursive: data.test.p -> data.test.q -> data.test.p');
});

test('a keyword that starts a ref is a rule name in a body', () => {
  const some = ['package test\nsome.foo := 3 if { false } else := 4\np if { some.foo == 4 }'];
  assert.equal(run(some, 'x := data.test.p'), bound('x := data.test.p', 'true'));
  const scalar = ['package test\nfalse.foo := 3 if { false } else := 4\np if { false.foo == 4 }'];
  assert.equal(run(scalar, 'x := data.test.p'), bound('x := data.test.p', 'true'));
  const plain = ['package test\np if { false } else := true\nq if { true == true }'];
  assert.equal(run(plain, 'x := data.test.q'), bound('x := data.test.q', 'true'));
});

test('default, else and import head a ref, and stay keywords otherwise', () => {
  for (const word of ['default', 'else', 'import']) {
    const head = [`package test\n${word}.foo := 1 if { false } else := 2\np if { ${word}.foo == 2 }`];
    assert.equal(run(head, 'x := data.test.p'), bound('x := data.test.p', 'true'));
  }
  // The genuine forms, in sources parsed after the ref-headed ones above.
  const dflt = ['package test\ndefault p := 9\np := 1 if { false }'];
  assert.equal(run(dflt, 'x := data.test.p'), bound('x := data.test.p', '9'));
  const imp = ['package test\nimport rego.v1\np := 7 if { true }'];
  assert.equal(run(imp, 'x := data.test.p'), bound('x := data.test.p', '7'));
  const chain = ['package test\np := 1 if { false } else := 2'];
  assert.equal(run(chain, 'x := data.test.p'), bound('x := data.test.p', '2'));
});
