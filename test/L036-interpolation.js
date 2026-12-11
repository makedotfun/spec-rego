// L036-interpolation: template strings `$"..."` and $`...` (DESIGN.md "Leaves"). Values as
// text, escapes, undefined parts, nested templates, templates as patterns, the `with` inside
// an expression, and internal.template_string called directly.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (modules, query, extra = {}) => rego({ modules, query, ...extra });
const bound = (value) =>
  `[{"bindings":{"x":${value}},"expressions":[{"text":"data.test.p = x","value":true}]}]`;
const p = (body) => [`package test\n\np := ${body}\n`];

test('values interpolate as text: strings raw, the rest in Rego text', () => {
  assert.equal(run(p('$"{42}, {13.37}, {true}, {"foo"}, {null}"'), 'data.test.p = x'), bound('"42, 13.37, true, foo, null"'));
  assert.equal(run(p('$"{[]}, {[1, "a"]}, {set()}, {{42}}, {{}}, {{"a": "b"}}"'), 'data.test.p = x'),
    bound('"[], [1, \\"a\\"], set(), {42}, {}, {\\"a\\": \\"b\\"}"'));
  assert.equal(run(p('$"{1e3} {1.0} {9007199254740993}"'), 'data.test.p = x'), bound('"1e3 1.0 9007199254740993"'));
  assert.equal(run(p('$"{false} {1 < 2}"'), 'data.test.p = x'), bound('"false true"'));
});

test('literal text, escapes, and the raw form', () => {
  assert.equal(run(p('$""'), 'data.test.p = x'), bound('""'));
  assert.equal(run(p('$"\\t\\n\\""'), 'data.test.p = x'), bound('"\\t\\n\\""'));
  assert.equal(run(p('$"\\{42}"'), 'data.test.p = x'), bound('"{42}"'));
  assert.equal(run(p('$"a\\\\{42}b"'), 'data.test.p = x'), bound('"a\\\\42b"'));
  assert.equal(run(p('$"a}b $c"'), 'data.test.p = x'), bound('"a}b $c"'));
  assert.equal(run(p('$`a\\nb`'), 'data.test.p = x'), bound('"a\\\\nb"'));
  assert.equal(run(p('$`a\\{42}b`'), 'data.test.p = x'), bound('"a{42}b"'));
  assert.equal(run(p('$`x\n{1}\ny`'), 'data.test.p = x'), bound('"x\\n1\\ny"'));
  assert.equal(run(p('$"\\ud83d\\ude00 \\ud83d"'), 'data.test.p = x'), bound('"😀 �"'));
});

test('an undefined part is <undefined>, and several values branch', () => {
  assert.equal(run(p('$"{input.x}, {data.y}"'), 'data.test.p = x', { input: '{}' }), bound('"<undefined>, <undefined>"'));
  assert.equal(run(p('$"{1 / 0}"'), 'data.test.p = x'), bound('"<undefined>"'));
  assert.throws(() => run(p('$"{1 / 0}"'), 'data.test.p = x', { strict: true }),
    (err) => err.code === 'eval_builtin_error' && err.message === 'div: divide by zero');
  const branching = ['package test\n\np contains $"v{v}" if {\n  v := [1, 2][_]\n}\n'];
  assert.equal(run(branching, 'data.test.p = x'), bound('["v1","v2"]'));
});

test('nested templates and expressions with refs, calls and with', () => {
  assert.equal(run(p('$"{$"{$"x"}"}"'), 'data.test.p = x'), bound('"x"'));
  assert.equal(run(p('$"{$`x{1}y`}"'), 'data.test.p = x'), bound('"x1y"'));
  assert.equal(run(p('$"{input.xs[1]} {input.x + 1}"'), 'data.test.p = x', { input: '{"x":4,"xs":[10,20]}' }), bound('"20 5"'));
  const withIn = ['package test\n\na := input.a\n\np := x if {\n  x := $"foo {a with input as {"a" : 42}}"\n}\n'];
  assert.equal(run(withIn, 'data.test.p = x', { input: '{}' }), bound('"foo 42"'));
});

test('a template as a pattern binds its variables', () => {
  const eq = ['package test\n\np := x if {\n  $"a{x}c" = "aXc"\n  x = "X"\n}\n'];
  assert.equal(run(eq, 'data.test.p = x'), bound('"X"'));
  const fn = ['package test\n\np := f("foo bar")\n\nf($" {x} {input.y}") := 42 if {\n  x = "foo"\n}\n'.replace('$" ', '$"')];
  assert.equal(run(fn, 'data.test.p = x', { input: '{"y":"bar"}' }), bound('42'));
  const two = ['package test\n\np := x if {\n  $"a{x} {y}c" = "a1 2 3c"\n  y = "2 3"\n  x = "1"\n}\n'];
  assert.equal(run(two, 'data.test.p = x'), bound('"1"'));
  assert.equal(run(['package test\n'], 'y = "Y"; x = $"a{y}c"'),
    '[{"bindings":{"x":"aYc","y":"Y"},"expressions":[{"text":"y = \\"Y\\"","value":true},{"text":"x = $\\"a{y}c\\"","value":true}]}]');
});

test('internal.template_string called directly', () => {
  assert.equal(run(p('internal.template_string(["a", 1, true, null])'), 'data.test.p = x'), bound('"a1truenull"'));
  assert.equal(run(p('internal.template_string([{42}, set(), "x"])'), 'data.test.p = x'), bound('"42<undefined>x"'));
  assert.throws(() => run(p('internal.template_string([[1]])'), 'data.test.p = x'),
    (err) => err.code === 'eval_internal_error' && err.message === 'illegal argument type: array');
  assert.throws(() => run(p('internal.template_string([{1, 2}])'), 'data.test.p = x'),
    (err) => err.code === 'eval_conflict_error' && err.message === 'template-strings must not produce multiple outputs');
});

test('the parse errors of a template string', () => {
  const bad = ['$"a{}b"', '$"{x = 1}"', '$"{x := 1}"', '$"{not input.x}"', '$"{1 2}"', '$"\\}"',
    '$"\\u00zz"', '$"abc{42', '$"abc"[0]', '$"{assign(x, 1)}"', '$"{eq(1, 1)}"', '$"a\nb"'];
  for (const body of bad) {
    assert.throws(() => run(p(body), 'data.test.p = x'), (err) => err.code === 'rego_parse_error', body);
  }
});
