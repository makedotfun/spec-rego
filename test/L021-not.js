// L021-not: negation, including the explicit-body `not { … }` and grouped `not (…)` forms
// (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bindings = (query, extra = {}) => JSON.parse(rego({ query, ...extra }))
  .map((row) => JSON.stringify(row.bindings ?? {}));
const fails = (query, code, message, extra = {}) => assert.throws(
  () => rego({ query, ...extra }),
  (err) => err.name === 'RegoError' && err.code === code && (message === undefined || err.message === message),
);
const rule = (body, imports = '') => ({
  modules: [`package test\n${imports}p := x if {\n${body}\n}\n`],
  query: 'data.test.p = x',
});

test('undefined and false are negated to true, true to nothing', () => {
  assert.deepEqual(bindings('not false'), ['{}']);
  assert.deepEqual(bindings('not true'), []);
  assert.deepEqual(bindings('not input.missing', { input: '{}' }), ['{}']);
  assert.deepEqual(bindings('not input.a', { input: '{"a":true}' }), []);
  assert.deepEqual(bindings('not input.a', { input: '{"a":false}' }), ['{}']);
  assert.deepEqual(bindings('not 1 == 2'), ['{}']);
  assert.deepEqual(bindings('not 1 == 1'), []);
  assert.deepEqual(bindings('not count([1]) == 2'), ['{}']);
  assert.deepEqual(bindings('not {1, 2} == {3}'), ['{}']);
  assert.deepEqual(bindings('not {1, 2} == {1, 2}'), []);
  assert.equal(rego({ query: 'not false' }),
    '[{"expressions":[{"text":"not false","value":true}]}]');
});

test('negated unification and equality over undefined', () => {
  assert.deepEqual(bindings('not input.missing = 1', { input: '{}' }), ['{}']);
  assert.deepEqual(bindings('not input.missing == 1', { input: '{}' }), []);
  assert.deepEqual(bindings('data.test.p = x', rule('\tnot input.missing == 1\n\tx := 1')), ['{"x":1}']);
  assert.deepEqual(bindings('not input.a = 1', { input: '{"a":2}' }), ['{}']);
  assert.deepEqual(bindings('not input.a = 1', { input: '{"a":1}' }), []);
  assert.deepEqual(bindings('x = 2; not x == 1'), ['{"x":2}']);
  assert.deepEqual(bindings('x = 1; not x == 1'), []);
});

test('bindings made inside a negation do not escape it', () => {
  assert.deepEqual(bindings('data.test.p = x', rule('\tnot { x = 1; x == 2 }\n\tx = 2', 'import future.keywords.not\n')), ['{"x":2}']);
  assert.deepEqual(bindings('y := [x | x = 1; not x == 2]; y = z'), ['{"y":[1],"z":[1]}']);
  assert.deepEqual(bindings('y := [x | x = 2; not x == 2]; y = z'), ['{"y":[],"z":[]}']);
  fails('not x == 1', 'rego_unsafe_var_error', 'var x is unsafe');
});

test('errors inside a negation: swallowed unless strict, conflicts always raised', () => {
  assert.deepEqual(bindings('not 1 / 0 == 1'), []);
  fails('not 1 / 0 == 1', 'eval_builtin_error', 'div: divide by zero', { strict: true });
  assert.deepEqual(bindings('data.test.p = x', rule('\tnot { 1 / 0 == 1 }\n\tx := 1', 'import future.keywords.not\n')), ['{"x":1}']);
  fails('data.test.p = x', 'eval_builtin_error', 'div: divide by zero',
    { ...rule('\tnot { 1 / 0 == 1 }\n\tx := 1', 'import future.keywords.not\n'), strict: true });
  assert.deepEqual(bindings('not count(input.x)', { input: '{"x":1}' }), ['{}']);
  const conflict = ['package test\nq := 1\nq := 2\np if { not data.test.q == 1 }\n'];
  fails('data.test.p = x', 'eval_conflict_error', undefined, { modules: conflict });
});

test('explicit bodies and groups under future.keywords and rego.v2', () => {
  const fk = 'import future.keywords\n';
  assert.deepEqual(bindings('data.test.p = x', { ...rule('\tnot { input.a; input.b }\n\tx := 1', fk), input: '{"a":true}' }), ['{"x":1}']);
  assert.deepEqual(bindings('data.test.p = x', { ...rule('\tnot { input.a; input.b }\n\tx := 1', fk), input: '{"a":true,"b":true}' }), []);
  assert.deepEqual(bindings('data.test.p = x', { ...rule('\tnot (input.a or input.b)\n\tx := 1', fk), input: '{"a":true}' }), []);
  assert.deepEqual(bindings('data.test.p = x', { ...rule('\tnot (input.a and input.b)\n\tx := 1', fk), input: '{"a":true,"b":false}' }), ['{"x":1}']);
  assert.deepEqual(bindings('data.test.p = x', { ...rule('\tnot { not { false } }\n\tx := 1', fk) }), []);
  assert.deepEqual(bindings('data.test.p = x', { ...rule('\tnot { not { true } }\n\tx := 1', fk) }), ['{"x":1}']);
  const v2 = 'import rego.v2\n';
  assert.deepEqual(bindings('data.test.p = x', { ...rule('\tnot { input.a; input.b }\n\tx := 1', v2), input: '{"a":true}' }), ['{"x":1}']);
  const only = 'import future.keywords.not\n';
  assert.deepEqual(bindings('data.test.p = x', { ...rule('\tnot { input.a; input.b }\n\tx := 1', only), input: '{"a":true}' }), ['{"x":1}']);
  assert.deepEqual(bindings('data.test.p = x', { ...rule('\tnot { every x in [1] { x == 2 } }\n\tx := 1', fk) }), ['{"x":1}']);
});

test('the explicit forms need their import, and malformed negations are refused', () => {
  fails('data.test.p = x', 'rego_parse_error', undefined, rule('\tnot { input.a; input.b }\n\tx := 1'));
  fails('data.test.p = x', 'rego_parse_error', undefined, rule('\tnot (input.a or input.b)\n\tx := 1'));
  fails('data.test.p = x', 'rego_parse_error', undefined, rule('\tnot { }\n\tx := 1', 'import future.keywords\n'));
  fails('not some x', 'rego_parse_error');
  fails('not not true', 'rego_parse_error');
  fails('not x := 2', 'rego_compile_error', 'cannot assign vars inside negated expression');
});

test('with on a negated literal, and negation in a rule head', () => {
  assert.deepEqual(bindings('not input.a with input as {}', { input: '{"a":true}' }), ['{}']);
  assert.deepEqual(bindings('not input.a with input as {"a": true}', { input: '{}' }), []);
  const modules = ['package test\np := x if {\n\tsome x\n\tx = [2, 1, 0][x]\n\tnot x == 0\n}\n'];
  assert.deepEqual(bindings('data.test.p = x', { modules }), ['{"x":1}']);
});
