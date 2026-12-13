// L036-interpolation: Template strings `$"..."` and $`...` (DESIGN.md "Leaves"): values as text, escapes, the
// `<undefined>` of a part with no value, and a template as a function argument pattern.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (modules, extra = {}) => rego({
  modules: Array.isArray(modules) ? modules : [modules],
  query: 'x := data.test.p',
  ...extra,
});
const bound = (value) => `[{\"bindings\":{\"x\":${value}},\"expressions\":[{\"text\":\"x := data.test.p\",\"value\":true}]}]`;
const Q = '"';

test('a template with no expression is its text, raw strings keep newlines', () => {
  assert.equal(run('package test\np := $""'), bound('""'));
  assert.equal(run('package test\np := $"foo bar"'), bound('"foo bar"'));
  assert.equal(run('package test\np := $`foo\nbar\n`'), bound('"foo\\nbar\\n"'));
});

test('escapes read as in a string, and \\{ is a literal brace', () => {
  assert.equal(run('package test\np := $"\\t\\n\\""'), bound('"\\t\\n\\""'));
  assert.equal(run('package test\np := $"\\{42}"'), bound('"{42}"'));
  assert.equal(run('package test\np := $`\\{42}`'), bound('"{42}"'));
});

test('parts take values as text: strings raw, others in their Rego text', () => {
  assert.equal(run(`package test\np := $"{42}, {13.37}, {true}, {${Q}foo${Q}}, {null}"`), bound('"42, 13.37, true, foo, null"'));
  const cols = `{[]} {[42, 13.37, true, ${Q}foo${Q}, null]} {set()} {{42}} {{}} {{${Q}a${Q}: ${Q}b${Q}}}`;
  assert.equal(run(`package test\np := $"${cols}"`), bound(JSON.stringify('[] [42, 13.37, true, "foo", null] set() {42} {} {"a": "b"}')));
  assert.equal(run('package test\np := $"{1 + 2} {1e2} {1.50}"'), bound('"3 1e2 1.50"'));
});

test('parts read variables, rules and refs, undefined as <undefined>', () => {
  assert.equal(run('package test\na := "foo"\nb := "bar"\np := $"{a} {b}"'), bound('"foo bar"'));
  assert.equal(run('package test\np := $"{input.x}, {data.y}"'), bound('"<undefined>, <undefined>"'));
  assert.equal(run('package test\na := "foo"\np := $"{a} {data.b} {input.c}"', { data: '{"b":"bar"}', input: '{"c":"baz"}' }), bound('"foo bar baz"'));
});

test('nested templates evaluate inside out, undefined inside and out', () => {
  assert.equal(run('package test\na := "foo"\nb := "bar"\np := $"{$"{a}"} {$"{$"{b}"} baz"}"'), bound('"foo bar baz"'));
  assert.equal(run('package test\np := $"{$"{data.a}"} {$"{$"{data.b}"} baz"}"', { data: '{"b":"bar"}' }), bound('"<undefined> bar baz"'));
});

test('a template is a function argument pattern', () => {
  const mod = 'package test\np := f("foo bar")\nf($"{x} {input.y}") := 42 if { x = "foo" }';
  assert.equal(run(mod, { input: '{"y":"bar"}' }), bound('42'));
  assert.equal(run('package test\np := f("foo bar")\nf($"{x} {input.y}") := 42 if { x = "nope" }', { input: '{"y":"bar"}' }), '[]');
});

test('not, assignment and empty expressions are parse errors', () => {
  for (const expr of ['not x', 'x := 1', 'x = 1', '']) {
    assert.throws(() => run(`package test\np := $\"{${expr}}\"`), (err) => err.code === 'rego_parse_error');
  }
});
