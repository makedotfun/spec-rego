// L016-imports: Imports: `import data.…` and `import input.…`, with and without `as`, the no-op imports (`rego.v1`,
// `future.keywords.*`), their compile errors. Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = ({ modules, data, input, query }) => {
  const arg = { modules, query };
  if (data !== undefined) arg.data = data;
  if (input !== undefined) arg.input = input;
  return rego(arg);
};

function throwsCode(code, modules, query = 'data.test.p') {
  assert.throws(() => rego({ modules, query }), (err) => {
    assert.equal(err.name, 'RegoError');
    assert.equal(err.code, code);
    return true;
  });
}

function compileError(modules, message, query = 'data.test.p') {
  assert.throws(() => rego({ modules, query }), (err) => {
    assert.deepEqual([err.name, err.code, err.message], ['RegoError', 'rego_compile_error', message]);
    return true;
  });
}

test('input imports, with and without an alias', () => {
  const input = '{"foo": 7, "a": {"b": 5}}';
  assert.equal(
    run({ modules: ['package test\nimport input.foo as bar\np := bar\n'], input, query: 'data.test.p' }),
    '[{"expressions":[{"text":"data.test.p","value":7}]}]',
  );
  assert.equal(
    run({ modules: ['package test\nimport input.foo\np := foo\n'], input, query: 'data.test.p' }),
    '[{"expressions":[{"text":"data.test.p","value":7}]}]',
  );
  assert.equal(
    run({ modules: ['package test\nimport input.a.b\np := b\n'], input, query: 'data.test.p' }),
    '[{"expressions":[{"text":"data.test.p","value":5}]}]',
  );
  assert.equal(
    run({ modules: ['package test\nimport input.a as x\np := x.b\n'], input, query: 'data.test.p' }),
    '[{"expressions":[{"text":"data.test.p","value":5}]}]',
  );
});

test('an input import in a rule head, and beside a data import', () => {
  assert.equal(
    run({
      modules: ['package test\nimport input.k as kk\np[kk] := 1\n'],
      input: '{"k": "a"}',
      query: 'data.test.p',
    }),
    '[{"expressions":[{"text":"data.test.p","value":{"a":1}}]}]',
  );
  assert.equal(
    run({
      modules: [
        'package test\nimport data.lib.x as lx\nimport input.y as iy\np if { lx == iy }\n',
        'package lib\nx := 5\n',
      ],
      input: '{"y": 5}',
      query: 'data.test.p',
    }),
    '[{"expressions":[{"text":"data.test.p","value":true}]}]',
  );
});

test('an import wins over a rule of the same name in a body; a local wins over an import', () => {
  assert.equal(
    run({
      modules: [
        'package test\nimport data.other.q as p\nr if { p == 1 }\np := 2\n',
        'package other\nq := 1\n',
      ],
      query: 'data.test.r',
    }),
    '[{"expressions":[{"text":"data.test.r","value":true}]}]',
  );
  assert.equal(
    run({
      modules: ['package test\nimport input.foo as x\np if { x := 1; x == 1 }\n'],
      input: '{"foo": 7}',
      query: 'data.test.p',
    }),
    '[{"expressions":[{"text":"data.test.p","value":true}]}]',
  );
});

test('bare data and input imports are no-ops', () => {
  assert.equal(
    run({
      modules: ['package test\nimport data\np := data.foo.bar\n', 'package foo\nbar := 42\n'],
      query: 'data.test.p',
    }),
    '[{"expressions":[{"text":"data.test.p","value":42}]}]',
  );
  assert.equal(
    run({
      modules: ['package test\nimport input\np := input.foo\n'],
      input: '{"foo": 9}',
      query: 'data.test.p',
    }),
    '[{"expressions":[{"text":"data.test.p","value":9}]}]',
  );
  assert.equal(
    run({ modules: ['package test\nimport future.keywords\np := 1\n'], query: 'data.test.p' }),
    '[{"expressions":[{"text":"data.test.p","value":1}]}]',
  );
});

test('a repeated import name is a compile error, whichever head it came from', () => {
  compileError(
    ['package test\nimport data.foo.bar\nimport data.foo.bar\np := bar\n'],
    'import must not shadow import data.foo.bar',
  );
  compileError(
    ['package test\nimport data.foo as bar\nimport data.baz as bar\np := bar\n'],
    'import must not shadow import data.foo as bar',
  );
  compileError(
    ['package test\nimport data.foo as bar\nimport input.foo as bar\np := bar\n'],
    'import must not shadow import data.foo as bar',
  );
  compileError(
    ['package test\nimport input.foo\nimport input.foo\np := 1\n'],
    'import must not shadow import input.foo',
  );
  compileError(
    ['package test\nimport data\nimport data\np := 1\n'],
    'import must not shadow import data',
  );
  compileError(
    ['package test\nimport future.keywords.in\nimport future.keywords.in\np := 1\n'],
    'import must not shadow import future.keywords["in"]',
  );
  compileError(
    ['package test\nimport rego.v1\nimport rego.v1\np := 1\n'],
    'import must not shadow import rego.v1',
  );
  compileError(
    ['package test\nimport rego.v1\nimport rego.v2\nimport rego.v2\np := 1\n'],
    'import must not shadow import rego.v2',
  );
  compileError(
    ['package test\nimport data.foo["bar baz"]\nimport data.foo["bar baz"]\np := 1\n'],
    'import must not shadow import data.foo["bar baz"]',
  );
});

test('two imports aliased to the wildcard never collide', () => {
  assert.equal(
    run({
      modules: ['package test\nimport data.foo as _\nimport data.bar as _\np := 1\n'],
      query: 'data.test.p',
    }),
    '[{"expressions":[{"text":"data.test.p","value":1}]}]',
  );
});

test('the parse errors of a bad import', () => {
  throwsCode('rego_parse_error', ['package test\nimport future.keywords.foobar\np := 1\n']);
  throwsCode('rego_parse_error', ['package test\nimport future.foo\np := 1\n']);
  throwsCode('rego_parse_error', ['package test\nimport future.keywords.in as foo\np := 1\n']);
  throwsCode('rego_parse_error', ['package test\nimport rego.v1 as foo\np := 1\n']);
  throwsCode('rego_parse_error', ['package test\nimport rego.v3\np := 1\n']);
  throwsCode('rego_parse_error', ['package test\nimport data.foo as data\np := 1\n']);
  throwsCode('rego_parse_error', ['package test\nimport data.foo as input\np := 1\n']);
  throwsCode('rego_parse_error', ['package test\nimport data.foo.if\np := 1\n']);
  throwsCode('rego_parse_error', ['package test\nimport data.foo["if"]\np := 1\n']);
  throwsCode('rego_parse_error', ['package test\nimport input.if\np := 1\n']);
  throwsCode('rego_parse_error', ['package test\nimport data.foo[0]\np := 1\n']);
  throwsCode('rego_parse_error', ['package test\nimport data.foo[x]\np := 1\n']);
  throwsCode('rego_parse_error', ['package test\nimport future\np := 1\n']);
  throwsCode('rego_parse_error', ['package test\nimport rego\np := 1\n']);
});

test('a keyword at the path end is fine with an alias, and in the middle without one', () => {
  assert.equal(
    run({
      modules: ['package test\nimport data.foo.if as x\np := x\n'],
      query: 'data.test.p',
    }),
    '[]',
  );
  assert.equal(
    run({
      modules: ['package test\nimport data.foo.as.bar\np := bar\n'],
      query: 'data.test.p',
    }),
    '[]',
  );
});

test('a future or rego import name collides with a data import of that name', () => {
  compileError(
    ['package test\nimport rego.v1\nimport data.foo.v1\np := 1\n'],
    'import must not shadow import rego.v1',
  );
  compileError(
    ['package test\nimport future.keywords\nimport data.foo.keywords\np := 1\n'],
    'import must not shadow import future.keywords',
  );
});

test('an input import alias resolves in partial rules and beside a default', () => {
  assert.equal(
    run({
      modules: ['package test\nimport input.k as kk\nimport input.v as vv\np[kk] := vv\n'],
      input: '{"k": "a", "v": 3}',
      query: 'data.test.p',
    }),
    '[{"expressions":[{"text":"data.test.p","value":{"a":3}}]}]',
  );
  assert.equal(
    run({
      modules: ['package test\nimport input.v as vv\ndefault p := 0\np := vv if { vv > 0 }\n'],
      input: '{"v": -1}',
      query: 'data.test.p',
    }),
    '[{"expressions":[{"text":"data.test.p","value":0}]}]',
  );
});
