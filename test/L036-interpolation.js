// L036-interpolation: template strings `$"…{expr}…"` and `` $`…` ``. Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (modules, query, input, data) => rego({ modules, query, input, data });
const bindings = (modules, query, input, data) =>
  JSON.parse(run(modules, query, input, data)).map((row) => JSON.stringify(row.bindings ?? {}));
const rule = (body) => [`package test\n\n${body}\n`];
const valueOf = (body, input, data) => bindings(rule(body), 'data.test.p = x', input, data);

test('quoted template: empty and plain', () => {
  assert.deepEqual(valueOf('p := $""'), ['{"x":""}']);
  assert.deepEqual(valueOf('p := $"foo bar baz"'), ['{"x":"foo bar baz"}']);
});

test('quoted template: escapes', () => {
  assert.deepEqual(valueOf('p := $"\\t\\n\\""'), ['{"x":"\\t\\n\\""}']);
  assert.deepEqual(valueOf('p := $"\\u0041"'), ['{"x":"A"}']);
});

test('quoted template: escaped braces are literal', () => {
  assert.deepEqual(valueOf('p := $"\\{42}"'), ['{"x":"{42}"}']);
  assert.deepEqual(valueOf('p := $"foo \\{42} bar"'), ['{"x":"foo {42} bar"}']);
  assert.deepEqual(valueOf('p := $"foo \\{42} bar \\{43} baz"'), ['{"x":"foo {42} bar {43} baz"}']);
  assert.deepEqual(valueOf('p := $"\\{{42}"'), ['{"x":"{42"}']);
});

test('quoted template: primitive values as text', () => {
  assert.deepEqual(
    valueOf('p := $"{42}, {13.37}, {true}, {"foo"}, {null}"'),
    ['{"x":"42, 13.37, true, foo, null"}'],
  );
});

test('quoted template: collection values as text', () => {
  assert.deepEqual(
    valueOf('p := $"{[]}, {[42, 13.37, true, "foo", null]}, {set()}, {{42}}, {{}}, {{"a": "b"}}"'),
    ['{"x":"[], [42, 13.37, true, \\"foo\\", null], set(), {42}, {}, {\\"a\\": \\"b\\"}"}'],
  );
});

test('quoted template: variables and refs', () => {
  assert.deepEqual(
    valueOf('a := "foo"\nb := "bar"\n\np := $"{a} {b}"'),
    ['{"x":"foo bar"}'],
  );
  assert.deepEqual(
    bindings(rule('a := "foo"\n\np := $"{data.test.a} {data.b} {input.c}"'), 'data.test.p = x', '{"c":"baz"}', '{"b":"bar"}'),
    ['{"x":"foo bar baz"}'],
  );
});

test('quoted template: nested templates', () => {
  assert.deepEqual(
    valueOf('a := "foo"\nb := "bar"\n\np := $"{$"{a}"} {$"{$"{b}"} baz"}"'),
    ['{"x":"foo bar baz"}'],
  );
});

test('quoted template: undefined parts render as <undefined>', () => {
  assert.deepEqual(valueOf('p := $"{input.x}, {data.y}"'), ['{"x":"<undefined>, <undefined>"}']);
  assert.deepEqual(
    bindings(rule('p := $"{$"{data.a}"} {$"{$"{data.b}"} baz"}"'), 'data.test.p = x', undefined, '{"b":"bar"}'),
    ['{"x":"<undefined> bar baz"}'],
  );
  assert.deepEqual(
    bindings(rule('p := $"{$"{data.a}"} {$"{$"{data.b}"} baz"}"'), 'data.test.p = x', undefined, '{"a":"foo"}'),
    ['{"x":"foo <undefined> baz"}'],
  );
});

test('raw template: empty, plain and multiline', () => {
  assert.deepEqual(valueOf('p := $``'), ['{"x":""}']);
  assert.deepEqual(valueOf('p := $`foo\nbar\nbaz\n`'), ['{"x":"foo\\nbar\\nbaz\\n"}']);
});

test('raw template: escaped braces are literal, other backslashes are not', () => {
  assert.deepEqual(valueOf('p := $`\\{42}`'), ['{"x":"{42}"}']);
  assert.deepEqual(valueOf('p := $`foo \\{42} bar`'), ['{"x":"foo {42} bar"}']);
  assert.deepEqual(valueOf('p := $`a\\nb`'), ['{"x":"a\\\\nb"}']);
});

test('raw template: values, variables, refs, nested and undefined', () => {
  assert.deepEqual(
    valueOf('p := $`{42},\n{13.37},\n{true},\n{"foo"},\n{null}`'),
    ['{"x":"42,\\n13.37,\\ntrue,\\nfoo,\\nnull"}'],
  );
  assert.deepEqual(
    valueOf('p := $`{[]},\n{[42, 13.37, true, "foo", null]},\n{set()},\n{{42}},\n{{}},\n{{"a": "b"}}`'),
    ['{"x":"[],\\n[42, 13.37, true, \\"foo\\", null],\\nset(),\\n{42},\\n{},\\n{\\"a\\": \\"b\\"}"}'],
  );
  assert.deepEqual(
    valueOf('a := "foo"\nb := "bar"\n\np := $`{a}\n{b}`'),
    ['{"x":"foo\\nbar"}'],
  );
  assert.deepEqual(valueOf('p := $`{input.x},\n{data.y}`'), ['{"x":"<undefined>,\\n<undefined>"}']);
  assert.deepEqual(
    valueOf('a := "foo"\nb := "bar"\n\np := $`{$"{a}"}\n{$`{$`{b}`}\nbaz`}`'),
    ['{"x":"foo\\nbar\\nbaz"}'],
  );
});

test('template in a query', () => {
  const mod = ['package test\n'];
  assert.deepEqual(bindings(mod, 'x = $""'), ['{"x":""}']);
  assert.deepEqual(bindings(mod, 'x = $"foo"'), ['{"x":"foo"}']);
  assert.deepEqual(
    bindings(mod, 'x = $"{true} {null} {42} {1.2} {"foo"} {[1, 2]} {{1}} {{"a": 1}}"'),
    ['{"x":"true null 42 1.2 foo [1, 2] {1} {\\"a\\": 1}"}'],
  );
  assert.deepEqual(
    bindings(['package test\n\np if {\n  false\n}\n'], 'x = $"{data.test.p} {input.y}"'),
    ['{"x":"<undefined> <undefined>"}'],
  );
  assert.deepEqual(
    bindings(
      ['package test\n\np if {\n  true\n}\n'],
      'x = 42; y = $"{x} {data.test.p} {data.a} {input.b}"',
      '{"b":"bar"}',
      '{"a":"foo"}',
    ),
    ['{"x":42,"y":"42 true foo bar"}'],
  );
});

test('template as a function argument binds its variables', () => {
  assert.deepEqual(
    bindings(
      rule('p := f("foo bar")\n\nf($"{x} {input.y}") := 42 if {\n    x = "foo"\n}'),
      'data.test.p = x',
      '{"y":"bar"}',
    ),
    ['{"x":42}'],
  );
  assert.deepEqual(
    bindings(
      rule('p := f("foo bar")\n\nf($`{x} {input.y}`) := 42 if {\n    x = "foo"\n}'),
      'data.test.p = x',
      '{"y":"bar"}',
    ),
    ['{"x":42}'],
  );
});

test('internal.template_string over an array of values', () => {
  assert.deepEqual(
    bindings(['package test\n'], 'x = internal.template_string(["a", 42, true, null, [1, "b"]])'),
    ['{"x":"a42truenull[1, \\"b\\"]"}'],
  );
});
