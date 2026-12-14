// L021-not: negation. Expected outcomes are OPA v1.23.0's (`opa eval`),
// checked case by case against the binary; the explicit body and the
// logic chain are the forms a module enables by importing them.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, extra = {}) => rego({ query, ...extra });
const row = (text) => `[{"expressions":[{"text":${JSON.stringify(text)},"value":true}]}]`;

function error(query, code, message, extra = {}) {
  assert.throws(() => run(query, extra), (err) => {
    assert.deepEqual([err.name, err.code, err.message], ['RegoError', code, message]);
    return true;
  });
}

test('a negated expression holds when it is false or undefined, and only then', () => {
  assert.equal(run('not false'), row('not false'));
  assert.equal(run('not true'), '[]');
  assert.equal(run('not 0'), '[]');
  assert.equal(run('not null'), '[]');
  assert.equal(run('not ""'), '[]');
  assert.equal(run('not input.b', { input: '{}' }), row('not input.b'));
  assert.equal(run('not input.a', { input: '{"a":false}' }), row('not input.a'));
  assert.equal(run('not 1 = 2'), row('not 1 = 2'));
  assert.equal(run('not 1 = 1'), '[]');
  assert.equal(run('not 1 == 2'), row('not 1 == 2'));
  assert.equal(run('not (1 == 2)'), row('not (1 == 2)'));
  assert.equal(run('x := 1; not x = 2; x'),
    '[{"bindings":{"x":1},"expressions":[{"text":"x := 1","value":true},'
    + '{"text":"not x = 2","value":true},{"text":"x","value":1}]}]');
});

test('bindings inside a negation do not escape it', () => {
  const modules = ['package t\np := y if { y := "v0"; not data.t.q[y] }\nq contains "v1"\n'];
  assert.equal(run('data.t.p', { modules }), row('data.t.p').replace('true', '"v0"'));
  assert.equal(run('i := 0; not input.xs[i] = 9', { input: '{"xs":[1,2]}' }),
    '[{"bindings":{"i":0},"expressions":[{"text":"i := 0","value":true},'
    + '{"text":"not input.xs[i] = 9","value":true}]}]');
});

test('a variable the negation names is bound by the rest of the body, after it if need be', () => {
  assert.equal(run('not x = 1; x = 2'),
    '[{"bindings":{"x":2},"expressions":[{"text":"x = 2","value":true},'
    + '{"text":"not x = 1","value":true}]}]');
  assert.equal(run('not x = 2; x = 2'), '[]');
  assert.equal(run('not x = 1; not y = 2; x = 3; y = 4'),
    '[{"bindings":{"x":3,"y":4},"expressions":[{"text":"x = 3","value":true},'
    + '{"text":"y = 4","value":true},{"text":"not x = 1","value":true},'
    + '{"text":"not y = 2","value":true}]}]');
  assert.equal(run('x = 2; not x = 1; z := 3'),
    '[{"bindings":{"x":2,"z":3},"expressions":[{"text":"x = 2","value":true},'
    + '{"text":"not x = 1","value":true},{"text":"z := 3","value":true}]}]');
  assert.equal(run('xs := [y | not y = 1; y = 2]; xs'),
    '[{"bindings":{"xs":[2]},"expressions":[{"text":"xs := [y | not y = 1; y = 2]","value":true},'
    + '{"text":"xs","value":[2]}]}]');
  assert.equal(run('every x in [1,2] { not y = 3; y = x }'),
    row('every x in [1,2] { not y = 3; y = x }'));
});

test('a variable bound nowhere else is unsafe inside a negation', () => {
  error('not x = 1', 'rego_unsafe_var_error', 'var x is unsafe');
  error('not input.xs[i]', 'rego_unsafe_var_error', 'var i is unsafe', { input: '{"xs":[1]}' });
  error('not input.xs[_]', 'rego_unsafe_var_error', 'var _ is unsafe', { input: '{"xs":[]}' });
  error('some x; not input.xs[x]', 'rego_unsafe_var_error', 'var x is unsafe', { input: '{"xs":[1]}' });
  error('not x = 1; x := 2', 'rego_compile_error', 'var x referenced above');
  error('not x = 1; some x; x = 2', 'rego_compile_error', 'var x referenced above');
  error('not x := 1', 'rego_compile_error', 'cannot assign vars inside negated expression');
  error('x := 1; not x := 2', 'rego_compile_error', 'cannot assign vars inside negated expression');
});

test('a builtin error inside the negated expression makes the negation undefined', () => {
  assert.equal(run('not 1/0 == 1'), '[]');
  assert.equal(run('not 1/0 == 1; x := 1'), '[]');
  error('not 1/0 == 1', 'eval_builtin_error', 'div: divide by zero', { strict: true });
  // Inside a rule the error is the rule's: the rule is undefined, and the
  // negation of an undefined rule holds.
  const modules = ['package t\np := 1/0\nq if { not data.t.p == 1 }\n'];
  assert.equal(run('data.t.q', { modules }), row('data.t.q'));
  error('data.t.q', 'eval_builtin_error', 'div: divide by zero', { modules, strict: true });
  // Inside a comprehension likewise: it is empty, and that is not [1].
  assert.equal(run('not [x | x := 1; 1/0 == 1] = [1]'), row('not [x | x := 1; 1/0 == 1] = [1]'));
});

test('a call undefined through its argument makes the negation undefined', () => {
  assert.equal(run('not input.b = 1', { input: '{}' }), row('not input.b = 1'));
  assert.equal(run('not input.b == 1', { input: '{}' }), '[]');
  assert.equal(run('not [input.b] = [1]', { input: '{}' }), '[]');
  assert.equal(run('not [1] = [2]'), row('not [1] = [2]'));
  assert.equal(run('not count(input.b) = 1', { input: '{}' }), '[]');
  const fn = ['package t\nf(x) := x if { x > 1 }\np if { not data.t.f(1) = 1 }\n'];
  assert.equal(run('data.t.p', { modules: fn }), '[]');
  const direct = ['package t\nf(x) := x if { x > 1 }\np if { not data.t.f(1) }\n'];
  assert.equal(run('data.t.p', { modules: direct }), row('data.t.p'));
});

test('with modifiers apply to the negated expression', () => {
  assert.equal(run('not input.a with input as {"b": 1}', { input: '{"a":true}' }),
    row('not input.a with input as {"b": 1}'));
  assert.equal(run('not input.a with input as {"a": 1}', { input: '{}' }), '[]');
  assert.equal(run('not data.x with data.x as 1'), '[]');
});

test('the explicit body, where a module enables it', () => {
  const head = 'package t\nimport future.keywords.not\n';
  assert.equal(run('data.t.p', { modules: [`${head}p if { not { input.a; input.b } }\n`], input: '{"a":true}' }),
    row('data.t.p'));
  assert.equal(run('data.t.p', { modules: [`${head}p if { not { input.a; input.b } }\n`], input: '{"a":true,"b":true}' }),
    '[]');
  // A variable named nowhere else is the body's own; a captured one is read.
  assert.equal(run('data.t.p', { modules: [`${head}p if { not { x = 1; x == 2 } }\n`] }), row('data.t.p'));
  assert.equal(run('data.t.p', { modules: [`${head}p if { x := 1; not { x == 2 } }\n`] }), row('data.t.p'));
  assert.equal(run('data.t.p', { modules: [`${head}p if { x := 2; not { x == 2 } }\n`] }), '[]');
  assert.equal(run('data.t.p', { modules: [`${head}p := x if { x := 1; not { x := 2; x == 2 } }\n`] }), '[]');
  assert.equal(run('data.t.p', { modules: [`${head}p if { not { 1/0 == 1 } }\n`] }), row('data.t.p'));
  assert.equal(run('data.t.p', { modules: [`${head}p if { not { not 1/0 == 1 } }\n`] }), '[]');
  // Without the import the braces are a set, and a body in them is a parse error.
  assert.equal(run('data.t.p', { modules: ['package t\np if { not {false} }\n'] }), '[]');
  assert.throws(() => run('data.t.p', { modules: ['package t\np if { not { input.a; input.b } }\n'] }),
    (err) => err.code === 'rego_parse_error');
});

test('and and or after a negated literal belong to the whole literal', () => {
  const modules = ['package t\nimport future.keywords\n'
    + 'p if { not { input.a; input.b } }\nq if { not { input.a and input.b } }\n'
    + 'r if { not (input.a or input.b) }\n'];
  assert.equal(run('data.t = x', { modules, input: '{"a":true}' }),
    '[{"bindings":{"x":{"p":true,"q":true}},"expressions":[{"text":"data.t = x","value":true}]}]');
  const v2 = ['package t\nimport rego.v2\np if { not input.a and input.b }\n'];
  assert.equal(run('data.t.p', { modules: v2, input: '{"a":false,"b":false}' }), '[]');
  assert.equal(run('data.t.p', { modules: v2, input: '{"a":false,"b":true}' }), row('data.t.p'));
});

test('illegal negations are parse errors', () => {
  for (const query of ['not not true', 'not some x in [1]', 'not every x in [1] { x == 1 }']) {
    assert.throws(() => run(query), (err) => err.code === 'rego_parse_error', query);
  }
});
