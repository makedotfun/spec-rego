// L021-not: negation. Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, extra = {}) => rego({ query, ...extra });
const rule = (body, extra = {}) => rego({ modules: [`package t\np if {\n${body}\n}\n`], query: 'data.t.p = x', ...extra });
const TRUE = '[{"bindings":{"x":true},"expressions":[{"text":"data.t.p = x","value":true}]}]';

function error(query, code, message, extra = {}) {
  assert.throws(() => rego({ query, ...extra }), (err) => {
    assert.deepEqual([err.name, err.code, err.message], ['RegoError', code, message]);
    return true;
  });
}

test('an undefined or false expression makes the negation hold', () => {
  assert.equal(rule('\tnot input.a', { input: '{}' }), TRUE);
  assert.equal(rule('\tnot input.a', { input: '{"a":false}' }), TRUE);
  assert.equal(rule('\tnot input.a', { input: '{"a":true}' }), '[]');
  assert.equal(rule('\tnot true = false'), TRUE);
  assert.equal(rule('\tnot true = true'), '[]');
  assert.equal(rule('\tnot data.q[[0]]', { data: '{"q":[1]}' }), TRUE);
});

test('a variable bound by a later literal is bound for the negation', () => {
  assert.equal(
    rego({ modules: ['package t\np := a if {\n\tnot a = f(1)\n\ta = f(2)\n}\nf(x) := x\n'], query: 'data.t.p = x' }),
    '[{"bindings":{"x":2},"expressions":[{"text":"data.t.p = x","value":true}]}]',
  );
  assert.equal(run('not x == 2; x = 1'), '[{"bindings":{"x":1},"expressions":[{"text":"x = 1","value":true},{"text":"not x == 2","value":true}]}]');
});

test('every variable of a negated expression must be bound outside it', () => {
  error('data.t.p = x', 'rego_unsafe_var_error', 'var x is unsafe', { modules: ['package t\np if {\n\tnot data.q[x]\n}\n'] });
  error('data.t.p = x', 'rego_unsafe_var_error', 'var x is unsafe', { modules: ['package t\np if {\n\tnot x = 1\n}\n'] });
  error('not input.a[_] == 2', 'rego_unsafe_var_error', 'var _ is unsafe', { input: '{"a":[1]}' });
  error('data.t.p = x', 'rego_compile_error', 'cannot assign vars inside negated expression', { modules: ['package t\np if {\n\tnot x := 1\n}\n'] });
});

test('a builtin error inside the negation makes it undefined, and is the answer when strict', () => {
  assert.equal(rule('\tnot 1 / 0 == 1'), '[]');
  error('data.t.p = x', 'eval_builtin_error', 'div: divide by zero', { modules: ['package t\np if {\n\tnot 1 / 0 == 1\n}\n'], strict: true });
});

test('a query captures a negated call before negating it', () => {
  assert.equal(run('not input.b == 1', { input: '{"a":true}' }), '[]');
  assert.equal(run('not input.b', { input: '{"a":true}' }), '[{"expressions":[{"text":"not input.b","value":true}]}]');
  assert.equal(run('not input.a == 1', { input: '{"a":true}' }), '[{"expressions":[{"text":"not input.a == 1","value":true}]}]');
});

test('not { … } negates a body in a module that enables it', () => {
  const modules = ['package t\nimport future.keywords\np if {\n\tnot {\n\t\tinput.a\n\t\tinput.b\n\t}\n}\nq if {\n\tnot {\n\t\tinput.a and input.b\n\t}\n}\nr if {\n\tnot (input.a or input.b)\n}\n'];
  assert.equal(
    rego({ modules, query: 'data.t = x', input: '{"a":true}' }),
    '[{"bindings":{"x":{"p":true,"q":true}},"expressions":[{"text":"data.t = x","value":true}]}]',
  );
  assert.equal(rego({ modules, query: 'data.t = x', input: '{}' }), '[{"bindings":{"x":{"p":true,"q":true,"r":true}},"expressions":[{"text":"data.t = x","value":true}]}]');
});

test('a not body binds its own variables and keeps them', () => {
  const modules = ['package t\nimport future.keywords\np := x if {\n\tx := 1\n\tnot {\n\t\tx := 2\n\t\tx == 2\n\t}\n}\n'];
  assert.equal(rego({ modules, query: 'data.t.p = x' }), '[]');
  error('data.t.p = x', 'rego_unsafe_var_error', 'var x is unsafe', {
    modules: ['package t\nimport future.keywords\np if {\n\tnot {\n\t\tx = 1\n\t}\n\tx == 1\n}\n'],
  });
});

test('without the future keyword, not { … } is a set term', () => {
  assert.equal(rule('\tnot {1}'), '[]');
  assert.throws(() => rego({ query: 'not { input.a; input.b }', input: '{}' }), (err) => err.code === 'rego_parse_error');
});
