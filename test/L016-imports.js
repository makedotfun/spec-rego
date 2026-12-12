// L016-imports: `import data.…` and `import input.…`, with and without `as`, the no-op imports (`rego.v1`,
// `future.keywords.*`), their compile errors (DESIGN.md "Compile stages", "Where OPA v1.23.0 decides"). Expected
// outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const input = '{"a":42,"b":{"c":7},"s":"x"}';
const run = (query, modules, extra = {}) => rego({ query, modules, input, ...extra });
const value = (query, modules, extra = {}) => {
  const out = JSON.parse(run(query, modules, extra));
  return out.length === 0 ? undefined : out[0].expressions[0].value;
};

function compileError(query, message, modules = []) {
  assert.throws(() => rego({ query, modules, input }), (err) => {
    assert.deepEqual([err.name, err.code, err.message], ['RegoError', 'rego_compile_error', message]);
    return true;
  });
}

function parseError(query, message, modules = []) {
  assert.throws(() => rego({ query, modules, input }), (err) => {
    assert.deepEqual([err.name, err.code, err.message], ['RegoError', 'rego_parse_error', message]);
    return true;
  });
}

test('an input import resolves, with and without as', () => {
  assert.equal(value('data.t.p', ['package t\nimport input.a\np := a']), 42);
  assert.equal(value('data.t.p', ['package t\nimport input.a as b\np := b']), 42);
  assert.equal(value('data.t.p', ['package t\nimport input.b\np := b.c']), 7);
  assert.equal(value('data.t.p', ['package t\nimport input.b as x\np := x.c']), 7);
});

test('an input alias resolves in calls, terms and head keys', () => {
  assert.equal(value('data.t.p', ['package t\nimport input.a as b\np := count([b])']), 1);
  assert.deepEqual(value('data.t.p', ['package t\nimport input.a as b\np := {"x": b}']), { x: 42 });
  assert.deepEqual(value('data.t.p', ['package t\nimport input.s as b\np[b] := 1']), { x: 1 });
});

test('a local shadows an input import, an argument too', () => {
  assert.equal(value('data.t.p', ['package t\nimport input.a as b\np := b if { b := 1 }']), 1);
  assert.equal(value('data.t.q', ['package t\nimport input.a as b\np := b if { b := 1 }\nq := b']), 42);
  assert.equal(value('data.t.f(7)', ['package t\nimport input.a as b\nf(b) := b']), 7);
});

test('a data import still resolves, and a rule name is not an alias', () => {
  assert.equal(value('data.test.p', ['package test\nimport data.lib\np := lib.x if { lib.x == 42 }', 'package lib\nx := 42']), 42);
  assert.equal(value('data.t.p', ['package t\nimport input.foo\nfoo := 1\np := foo'], { input: '{"foo":99}' }), 99);
  assert.equal(value('data.t.foo', ['package t\nimport input.foo\nfoo := 1'], { input: '{"foo":99}' }), 1);
});

test('the no-op imports change nothing', () => {
  assert.equal(value('data.t.p', ['package t\nimport rego.v1\np := 1']), 1);
  assert.equal(value('data.t.p', ['package t\nimport rego.v2\np := 1']), 1);
  assert.equal(value('data.t.p', ['package t\nimport future.keywords\np := 1']), 1);
  assert.equal(value('data.t.p', ['package t\nimport future.keywords.if\np if { true }']), true);
  assert.equal(value('data.t.p', ['package t\nimport future.keywords.and\np := 1']), 1);
});

test('a duplicate import names the first import', () => {
  compileError('data.t.p', 'import must not shadow import data.foo', ['package t\nimport data.foo\nimport data.foo\np := 1']);
  compileError('data.t.p', 'import must not shadow import data.foo as x', ['package t\nimport data.foo as x\nimport data.bar as x\np := 1']);
  compileError('data.t.p', 'import must not shadow import input.a as b', ['package t\nimport input.a as b\nimport input.c as b\np := 1']);
  compileError('data.t.p', 'import must not shadow import data.foo as x', ['package t\nimport data.foo as x\nimport input.bar as x\np := 1']);
  compileError('data.t.p', 'import must not shadow import future.keywords', ['package t\nimport future.keywords\nimport future.keywords\np := 1']);
  compileError('data.t.p', 'import must not shadow import rego.v1', ['package t\nimport rego.v1\nimport rego.v1\np := 1']);
  compileError('data.t.p', 'import must not shadow import data.a', ['package t\nimport data.a\nimport data.b as a\nimport data.c as a\np := 1']);
  assert.equal(value('data.t.p', ['package t\nimport future.keywords.if\nimport future.keywords.in\np := 1']), 1);
  assert.equal(value('data.t.p', ['package t\nimport data.foo as x\np := 1', 'package u\nimport data.bar as x\nq := 2']), 1);
});

test('a reserved alias is a parse error', () => {
  parseError('data.t.p', 'unexpected import alias, must not be a reserved name, got: input', ['package t\nimport data.foo as input\np := 1']);
  parseError('data.t.p', 'unexpected import alias, must not be a reserved name, got: data', ['package t\nimport data.foo as data\np := 1']);
});

test('an import path may not end in a keyword without an alias', () => {
  parseError('data.t.p', 'unexpected import path, must not end with a keyword, got: if', ['package t\nimport data.foo.if\np := 1']);
  parseError('data.t.p', 'unexpected import path, must not end with a keyword, got: as', ['package t\nimport data.foo.as\np := 1']);
  assert.equal(value('data.t.p', ['package t\nimport data.foo.and\np := 1']), 1);
  assert.equal(value('data.t.p', ['package t\nimport data.foo.if as x\np := x'], { data: '{"foo":{"if":42}}' }), 42);
});

test('a future import names a known keyword', () => {
  parseError('data.t.p', 'unexpected keyword, must be one of [and contains every if in not or]', ['package t\nimport future.keywords.bogus\np := 1']);
  parseError('data.t.p', 'invalid import, must be `future.keywords`', ['package t\nimport future\np := 1']);
  parseError('data.t.p', 'invalid import, must be `future.keywords`', ['package t\nimport future.foo\np := 1']);
  parseError('data.t.p', '`future` imports cannot be aliased', ['package t\nimport future.keywords as x\np := 1']);
});

test('a rego import is v1 or v2, unaliased', () => {
  parseError('data.t.p', 'invalid import `rego.v3`, must be one of: `rego.v1`, `rego.v2`', ['package t\nimport rego.v3\np := 1']);
  parseError('data.t.p', 'invalid import `rego`, must be one of: `rego.v1`, `rego.v2`', ['package t\nimport rego\np := 1']);
  parseError('data.t.p', '`rego` imports cannot be aliased', ['package t\nimport rego.v1 as x\np := 1']);
});

test('an import path element must be a string', () => {
  parseError('data.t.p', 'unexpected number token: expecting string', ['package t\nimport data.foo[0]\np := 1']);
  parseError('data.t.p', 'unexpected boolean token: expecting string', ['package t\nimport data.foo[true]\np := 1']);
  assert.equal(value('data.t.p', ['package t\nimport data.foo["x"]\np := x', 'package foo\nx := 7']), 7);
});

test('a function argument may not shadow input or data', () => {
  compileError('data.t.f(1)', 'args must not shadow input (use a different variable name)', ['package t\nf(input) := 1']);
  compileError('data.t.f(1)', 'args must not shadow data (use a different variable name)', ['package t\nf(data) := 1']);
  assert.equal(value('data.t.f(7)', ['package t\nf(x) := x']), 7);
});

test('the parse error stands before the compile errors', () => {
  parseError('data.t.p', 'unexpected import alias, must not be a reserved name, got: input', ['package t\nimport data.foo as input\nimport data.foo\nimport data.foo\np := 1']);
  compileError('data.t.f(1)', 'args must not shadow input (use a different variable name)', ['package t\nimport data.foo\nimport data.foo\nf(input) := 1']);
});
