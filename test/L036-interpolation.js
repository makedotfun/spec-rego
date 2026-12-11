// L036-interpolation: template strings `$"…{expr}…"` and `` $`…` `` (DESIGN.md "Leaves"). Expected outcomes are
// OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const value = (query, extra = {}) => JSON.parse(rego({ query, ...extra }))[0]?.bindings.x;
const error = (query, extra = {}) => {
  try {
    rego({ query, ...extra });
  } catch (err) {
    return [err.code, err.message];
  }
  return null;
};
const moduleValue = (body, extra = {}) =>
  JSON.parse(rego({ modules: [`package test\n\n${body}\n`], query: 'data.test.p = x', ...extra }))[0]?.bindings.x;

test('literal text and escapes', () => {
  assert.equal(value('x := $""'), '');
  assert.equal(value('x := $"hello"'), 'hello');
  assert.equal(value('x := $`hello`'), 'hello');
  assert.equal(value('x := $"\\"\\\\\\/\\b\\f\\n\\r\\t\\u0041"'), '"\\/\b\f\n\r\tA');
  assert.equal(value('x := $"\\{42}"'), '{42}');
  assert.equal(value('x := $"\\{{42}"'), '{42');
  assert.equal(value('x := $"\\\\{42}"'), '\\42');
  assert.equal(value('x := $`\\{42}`'), '{42}');
  assert.equal(value('x := $`\\\\{42}`'), '\\{42}');
  assert.equal(value('x := $`\\n\\t\\\\`'), '\\n\\t\\\\');
  assert.equal(value('x := $`a\nb`'), 'a\nb');
  assert.equal(value('x := $"}"'), '}');
  assert.equal(error('x := $"\\}"')[0], 'rego_parse_error');
  assert.equal(error('x := $"\\q"')[0], 'rego_parse_error');
  assert.equal(error('x := $"abc')[0], 'rego_parse_error');
  assert.equal(error('x := $x')[0], 'rego_parse_error');
  assert.equal(error('x := -$"a"')[0], 'rego_parse_error');
  assert.equal(error('x := $"a"[0]')[0], 'rego_parse_error');
  assert.equal(error('x := $"a".foo')[0], 'rego_parse_error');
});

test('values as text', () => {
  assert.equal(value('x := $"{42}, {13.37}, {true}, {false}, {"foo"}, {null}"'), '42, 13.37, true, false, foo, null');
  assert.equal(value('x := $"{1.0} {1e3} {-0} {12345678901234567890}"'), '1.0 1e3 -0 12345678901234567890');
  assert.equal(value('x := $"{[]}, {[42, "foo"]}, {set()}, {{42}}, {{3, 1, 2}}, {{}}"'), '[], [42, "foo"], set(), {42}, {1, 2, 3}, {}');
  assert.equal(value('x := $"{{"b": 2, "a": 1}}"'), '{"a": 1, "b": 2}');
  assert.equal(value('x := $"{"a\\"b\\nc"}"'), 'a"b\nc');
  assert.equal(value('x := $"{42 == 42} {1 in [1, 2]}"'), 'true true');
});

test('undefined parts and builtin errors', () => {
  assert.equal(value('x := $"{input.x}, {data.y}"'), '<undefined>, <undefined>');
  assert.equal(value('x := $"a{$"b{input.y}c"}d"'), 'ab<undefined>cd');
  assert.equal(value('x := $"{count(input.xs)}"'), '<undefined>');
  assert.equal(value('x := $"{1 / 0}"'), '<undefined>');
  assert.deepEqual(error('x := $"{1 / 0}"', { strict: true }), ['eval_builtin_error', 'div: divide by zero']);
  assert.equal(value('x := $"{input.x}"', { strict: true }), '<undefined>');
});

test('expressions in braces', () => {
  assert.equal(value('x := $"{"}"}"'), '}');
  assert.equal(value('x := $"{{"a": {"b": 1}}}"'), '{"a": {"b": 1}}');
  assert.equal(value('x := $"{$"inner"}"'), 'inner');
  assert.equal(value('x := $`{$"a{1}b"}`'), 'a1b');
  assert.equal(error('x := $"{}"')[0], 'rego_parse_error');
  assert.equal(error('x := $"{not true}"')[0], 'rego_parse_error');
  assert.equal(error('x := $"{y := 42}"')[0], 'rego_parse_error');
  assert.equal(error('x := $"{y = 42}"')[0], 'rego_parse_error');
  assert.deepEqual(error('x := $"{[1, 2][_]}"'), ['rego_compile_error', 'var _ is undeclared']);
  assert.deepEqual(error('x := $"a{_}b"'), ['rego_unsafe_var_error', 'var _ is unsafe']);
  assert.deepEqual(error('x := $"{[_]}"'), ['rego_compile_error', 'var _ is undeclared']);
  assert.deepEqual(error('x := $"{count(_)}"'), ['rego_compile_error', 'var _ is undeclared']);
});

test('variables, refs and rules', () => {
  assert.equal(value('x := $"{input.xs[1]}"', { input: '{"xs":[10,20]}' }), '20');
  assert.equal(moduleValue('p := $"{q}"\nq := 42'), '42');
  assert.equal(moduleValue('p := $"{q}"\nq := input.x if { input.x > 0 }'), '<undefined>');
  assert.deepEqual(moduleValue('p contains $"n{n}" if { n := [1, 2][_] }'), ['n1', 'n2']);
  const rows = JSON.parse(rego({ query: 'y = [1, 2][_]; x := $"{y}"' }));
  assert.deepEqual(rows.map((r) => r.bindings.x).sort(), ['1', '2']);
});

test('a template in a function argument pattern binds nothing', () => {
  const body = 'p := f("foo bar")\nf($"{x} {input.y}") := 42 if { x = "foo" }';
  assert.equal(moduleValue(body, { input: '{"y":"bar"}' }), 42);
  const miss = 'p := f("zzz bar")\nf($"{x} {input.y}") := 42 if { x = "foo" }';
  assert.equal(moduleValue(miss, { input: '{"y":"bar"}' }), undefined);
  assert.equal(moduleValue('p := f(["a1"])\nf([$"a{x}"]) := x if { x = 1 }'), 1);
  assert.equal(moduleValue('p := f("<undefined>")\nf($"{input.y}") := 42 if { true }'), 42);
});

test('internal.template_string', () => {
  assert.equal(value('x := internal.template_string(["a", 42, "b"])'), 'a42b');
  assert.equal(value('x := internal.template_string([])'), '');
  assert.equal(value('x := internal.template_string([set()])'), '<undefined>');
  assert.equal(value('x := internal.template_string([{1}])'), '1');
  assert.deepEqual(error('x := internal.template_string([{1, 2}])'),
    ['eval_conflict_error', 'template-strings must not produce multiple outputs']);
  assert.deepEqual(error('x := internal.template_string([[1]])'),
    ['eval_internal_error', 'illegal argument type: array']);
  assert.deepEqual(error('x := internal.template_string([{"a": 1}])'),
    ['eval_internal_error', 'illegal argument type: object']);
});
