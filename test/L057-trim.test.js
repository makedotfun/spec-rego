import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { parseJSON } from '../src/core/json.js';
import { rego } from '../src/index.js';
import { builtinOf } from '../src/core/registry.js';

function builtin(name, args) {
  return builtinOf(name).fn(args, { name, ctx: null });
}

function query(expression) {
  return JSON.parse(rego({ query: expression }))[0].expressions[0].value;
}

test('generated L057 public examples pass through the public API', () => {
  const cases = JSON.parse(readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../examples/L057-trim.json'), 'utf8'))
    .filter((example) => example.modules.length === 1 && example.modules[0].includes('package generated'));
  assert.ok(cases.length >= 18);
  for (const example of cases) {
    const actual = JSON.parse(rego({
      modules: example.modules,
      data: example.data,
      query: example.query,
      strict: example.strict,
      ...(example.input === undefined ? {} : { input: example.input }),
    }));
    assert.deepEqual(actual.map((row) => row.bindings ?? {}), example.expect.result, example.id);
  }
});

test('cutset trimming removes any matching Unicode code point at either edge', () => {
  assert.equal(builtin('trim', ['¡¡¡foo, bar!!!', '!¡']), 'foo, bar');
  assert.equal(builtin('trim_left', ['¡¡¡foo!!!', '¡']), 'foo!!!');
  assert.equal(builtin('trim_right', ['¡¡¡foo!!!', '!']), '¡¡¡foo');
  assert.equal(builtin('trim', ['🙂🙂word🙂', '🙂']), 'word');
  assert.equal(builtin('trim', ['word', '']), 'word');
});

test('prefix and suffix trimming remove one exact occurrence only', () => {
  assert.equal(builtin('trim_prefix', ['foobarfoo', 'foo']), 'barfoo');
  assert.equal(builtin('trim_suffix', ['foobarfoo', 'foo']), 'foobar');
  assert.equal(builtin('trim_prefix', ['foobar', 'bar']), 'foobar');
  assert.equal(builtin('trim_suffix', ['foobar', 'foo']), 'foobar');
  assert.equal(builtin('trim_prefix', ['word', '']), 'word');
  assert.equal(builtin('trim_suffix', ['word', '']), 'word');
});

test('trim_space follows Go Unicode IsSpace rather than JavaScript trim', () => {
  assert.equal(builtin('trim_space', ['\u0085\u00a0\u2007word\u202f\u3000']), 'word');
  assert.equal(builtin('trim_space', ['\u200bword\u200b']), '\u200bword\u200b');
  assert.equal(builtin('trim_space', ['\t\n word \r']), 'word');
});

test('wrong operand types retain OPA RegoError code and message', () => {
  assert.throws(
    () => builtin('trim', [parseJSON('1'), 'x']),
    (error) => error.name === 'RegoError' && error.code === 'eval_type_error' &&
      error.message === 'trim: operand 1 must be string but got number',
  );
  assert.equal(query('trim("...foo.bar...", ".")'), 'foo.bar');
});
