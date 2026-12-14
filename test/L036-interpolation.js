// L036-interpolation: template strings `$"…{expr}…"` and `` $`…` ``.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (modules, query, extra = {}) => rego({ modules, query, ...extra });
const bound = (text, value) =>
  `[{"bindings":{"x":${value}},"expressions":[{"text":${JSON.stringify(text)},"value":true}]}]`;

test('empty and plain templates, escapes, escaped braces', () => {
  const modules = ['package test\np := $""\nq := $"foo bar baz"\nr := $"\\t\\n\\""\ns := $"\\{42}"\nt := $"foo \\{42} bar \\{43} baz"\nu := $"\\{{42}"'];
  assert.equal(run(modules, 'data.test.p = x'), bound('data.test.p = x', '""'));
  assert.equal(run(modules, 'data.test.q = x'), bound('data.test.q = x', '"foo bar baz"'));
  assert.equal(run(modules, 'data.test.r = x'), bound('data.test.r = x', '"\\t\\n\\""'));
  assert.equal(run(modules, 'data.test.s = x'), bound('data.test.s = x', '"{42}"'));
  assert.equal(run(modules, 'data.test.t = x'), bound('data.test.t = x', '"foo {42} bar {43} baz"'));
  assert.equal(run(modules, 'data.test.u = x'), bound('data.test.u = x', '"{42"'));
});

test('values render as text, numbers keep their spelling', () => {
  const modules = ['package test\np := $"{42}, {13.37}, {true}, {"foo"}, {null}, {1.0}, {1e2}, {1.50}"\nq := $"{[]}, {[42, 13.37, true, "foo", null]}, {set()}, {{42}}, {{}}, {{"a": "b"}}"'];
  assert.equal(run(modules, 'data.test.p = x'), bound('data.test.p = x', '"42, 13.37, true, foo, null, 1.0, 1e2, 1.50"'));
  assert.equal(
    run(modules, 'data.test.q = x'),
    bound('data.test.q = x', '"[], [42, 13.37, true, \\"foo\\", null], set(), {42}, {}, {\\"a\\": \\"b\\"}"'),
  );
  assert.equal(run(['package test\n'], 'x = $"{false}"'), bound('x = $"{false}"', '"false"'));
  assert.equal(run(['package test\n'], 'x = $"{{2, 1}}"'), bound('x = $"{{2, 1}}"', '"{1, 2}"'));
});

test('undefined parts render as <undefined>, nested templates included', () => {
  const modules = ['package test\np := $"{input.x}, {data.y}"\nq := $"{$"{data.a}"} {$"{$"{data.b}"} baz"}"'];
  assert.equal(run(modules, 'data.test.p = x'), bound('data.test.p = x', '"<undefined>, <undefined>"'));
  assert.equal(
    run(modules, 'data.test.q = x', { data: '{"b":"bar"}' }),
    bound('data.test.q = x', '"<undefined> bar baz"'),
  );
  assert.equal(
    run(modules, 'data.test.q = x', { data: '{"a":"foo"}' }),
    bound('data.test.q = x', '"foo <undefined> baz"'),
  );
  assert.equal(run(['package test\n'], 'x = $"{$"{input.z}"}"'), bound('x = $"{$"{input.z}"}"', '"<undefined>"'));
});

test('raw form: newlines verbatim, only \\{ escapes, backslash stays literal', () => {
  const modules = ['package test\np := $`foo\nbar\nbaz\n`\nq := $`\\\\{42}`\nr := $`a\\nb`\ns := $`a\\rb`'];
  assert.equal(run(modules, 'data.test.p = x'), bound('data.test.p = x', '"foo\\nbar\\nbaz\\n"'));
  assert.equal(run(modules, 'data.test.q = x'), bound('data.test.q = x', '"\\\\{42}"'));
  assert.equal(run(modules, 'data.test.r = x'), bound('data.test.r = x', '"a\\\\nb"'));
  assert.equal(run(modules, 'data.test.s = x'), bound('data.test.s = x', '"a\\\\rb"'));
  assert.equal(run(['package test\n'], 'x = $`{42},\n{true}`'), bound('x = $`{42},\n{true}`', '"42,\\ntrue"'));
});

test('template expressions: variables, refs, comments, braces in strings, unicode escapes', () => {
  const modules = ['package test\na := "foo"\nb := "bar"\np := $"{a} {b} {data.test.a} {data.b} {input.c}"'];
  assert.equal(
    run(modules, 'data.test.p = x', { data: '{"b":"bar"}', input: '{"c":"baz"}' }),
    bound('data.test.p = x', '"foo bar foo bar baz"'),
  );
  assert.equal(run(['package test\n'], 'x = $"{"{"}"'), bound('x = $"{"{"}"', '"{"'));
  assert.equal(run(['package test\n'], 'x = $"{1 # foo\n}"'), bound('x = $"{1 # foo\n}"', '"1"'));
  assert.equal(run(['package test\n'], 'x = $"\\u0041\\uD83D\\uDE00"'), bound('x = $"\\u0041\\uD83D\\uDE00"', '"A😀"'));
  assert.equal(run(['package test\n'], 'x = $"\\uD83D"'), bound('x = $"\\uD83D"', '"�"'));
});

test('templates in queries, and template equality', () => {
  assert.equal(run(['package test\n'], 'x = $""'), bound('x = $""', '""'));
  assert.equal(run(['package test\n'], 'x = $"foo"'), bound('x = $"foo"', '"foo"'));
  assert.equal(run(['package test\n'], '$"a" == $"a"'), '[{"expressions":[{"text":"$\\"a\\" == $\\"a\\"","value":true}]}]');
  assert.equal(
    run(['package test\np if { true }'], 'x = 42; y = $"{x} {data.test.p} {data.a} {input.b}"', { data: '{"a":"foo"}', input: '{"b":"bar"}' }),
    '[{"bindings":{"x":42,"y":"42 true foo bar"},"expressions":[{"text":"x = 42","value":true},{"text":"y = $\\"{x} {data.test.p} {data.a} {input.b}\\"","value":true}]}]',
  );
});

test('a template as a function argument pattern binds by splitting', () => {
  const modules = ['package test\np := f(" foo bar ")\nf($" {x} {input.y} ") := 42 if { x = "foo" }'];
  assert.equal(run(modules, 'data.test.p = x', { input: '{"y":"bar"}' }), bound('data.test.p = x', '42'));
  const split = ['package test\nf($"a{x}") := x if { x = "b" }'];
  assert.equal(run(split, 'data.test.f("ab") = y'), '[{"bindings":{"y":"b"},"expressions":[{"text":"data.test.f(\\"ab\\") = y","value":true}]}]');
  const both = ['package test\nf($" {x}{y} ") := [x, y] if { x = "a"; y = "b" }'];
  assert.equal(run(both, 'data.test.f(" ab ") = y'), '[{"bindings":{"y":["a","b"]},"expressions":[{"text":"data.test.f(\\" ab \\") = y","value":true}]}]');
  const ground = ['package test\nf($"a{[1, 2]}") := 1'];
  assert.equal(run(ground, 'data.test.f("a[1, 2]") = y'), '[{"bindings":{"y":1},"expressions":[{"text":"data.test.f(\\"a[1, 2]\\") = y","value":true}]}]');
  assert.equal(run(ground, 'data.test.f("a[1,2]") = y'), '[]');
});

test('with inside a template expression applies to that part alone', () => {
  const modules = ['package test\na := input.a\np := x if {\n  x := $"foo {a with input as {"a" : 42}}"\n}'];
  assert.equal(run(modules, 'data.test.p = x'), bound('data.test.p = x', '"foo 42"'));
  const two = ['package test\na := input.a\np := x if {\n  x := $"foo {a with input as {"a" : 42}} {input.b}"\n}'];
  assert.equal(run(two, 'data.test.p = x'), bound('data.test.p = x', '"foo 42 <undefined>"'));
});

test('a wildcard inside a template expression does not collide with one outside', () => {
  // One-element input: the inner `_` (renamed to a fresh wildcard) binds index 0 and yields "a". Had it
  // collided with the outer `_ = 2`, the part would be input.a[2] and render "<undefined>" instead.
  assert.equal(
    run(['package test\n'], 'x = 1; _ = 2; y = $"v{input.a[_]}"', { input: '{"a":["a"]}' }),
    '[{"bindings":{"x":1,"y":"va"},"expressions":[{"text":"x = 1","value":true},{"text":"_ = 2","value":true},{"text":"y = $\\"v{input.a[_]}\\"","value":true}]}]',
  );
  assert.equal(
    run(['package test\n'], '_ := 7; y = $"v{input.a[_]}"', { input: '{"a":["a"]}' }),
    '[{"bindings":{"y":"va"},"expressions":[{"text":"_ := 7","value":true},{"text":"y = $\\"v{input.a[_]}\\"","value":true}]}]',
  );
});

test('a part with several values is the template conflict error', () => {
  // OPA reports the wildcard itself as undeclared at compile time (L032, unlanded); this head reaches the
  // template's own check instead: the part takes two values, so the template must not produce two outputs.
  assert.throws(
    () => run(['package test\np := [1, 2]\nq := $"v{data.test.p[_]}"'], 'data.test.q = x'),
    (err) => err.code === 'eval_conflict_error'
      && err.message === 'template-strings must not produce multiple outputs',
  );
});

test('template parse errors: only the code is OPA\'s', () => {
  const bad = [
    'package test\np := $"{"',
    'package test\np := $"{}"',
    'package test\np := $"a{b"',
    'package test\np := $"a\\}b"',
    'package test\np := $"a\\$b"',
    'package test\np := $$"x"',
    'package test\np := $"abc"[1]',
    'package test\np := $"abc".foo',
    'package test\np := $"{1 = 1}"',
    'package test\np := $"{y := 1}"',
    'package test\np := $"{not true}"',
    'package test\np := $`a\\`b`',
  ];
  for (const module of bad) {
    assert.throws(() => run([module], 'data.test.p = x'), (err) => err.code === 'rego_parse_error', module);
  }
  assert.equal(run(['package test\np := $"a}b"'], 'data.test.p = x'), bound('data.test.p = x', '"a}b"'));
});

test('internal.template_string joins values as text', () => {
  // OPA's contract (topdown/template_string.go + print.go): each operand is a string (as itself), a
  // number/boolean/null (by textOf), or a set (its elements, cross-producted); anything else is the internal error.
  assert.equal(
    run(['package test\n'], 'x = internal.template_string(["a", 42, true, null, {"b"}])'),
    bound('x = internal.template_string(["a", 42, true, null, {"b"}])', '"a42truenullb"'),
  );
  assert.equal(
    run(['package test\n'], 'x = internal.template_string([set()])'),
    bound('x = internal.template_string([set()])', '"<undefined>"'),
  );
  assert.equal(
    run(['package test\n'], 'x = internal.template_string([])'),
    bound('x = internal.template_string([])', '""'),
  );
  assert.throws(
    () => run(['package test\n'], 'x = internal.template_string(["a", [1, "b"]])'),
    (err) => err.code === 'eval_internal_error' && err.message === 'illegal argument type: array',
  );
  assert.throws(
    () => run(['package test\n'], 'x = internal.template_string([{"a", "b"}])'),
    (err) => err.code === 'eval_conflict_error'
      && err.message === 'template-strings must not produce multiple outputs',
  );
  assert.throws(
    () => run(['package test\n'], 'x = internal.template_string("nope")'),
    (err) => err.code === 'rego_type_error',
  );
});
