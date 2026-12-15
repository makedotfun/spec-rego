// L054-types: the seven is_* predicates and type_name over every Rego type.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, extra = {}) => rego({ query, ...extra });
const bound = (text, value) =>
  `[{"bindings":{"x":${value}},"expressions":[{"text":${JSON.stringify(text)},"value":true}]}]`;

const VALUES = [
  ['null', 'null'],
  ['true', 'boolean'],
  ['false', 'boolean'],
  ['42', 'number'],
  ['-42.0', 'number'],
  ['1e10', 'number'],
  ['"s"', 'string'],
  ['""', 'string'],
  ['[]', 'array'],
  ['[1, "a"]', 'array'],
  ['{}', 'object'],
  ['{"a": 1}', 'object'],
  ['set()', 'set'],
  ['{1, 2}', 'set'],
];

test('type_name names every type', () => {
  for (const [value, name] of VALUES) {
    const query = `x := type_name(${value})`;
    assert.equal(run(query), bound(query, JSON.stringify(name)), query);
  }
});

test('each is_* predicate holds for its own type and no other', () => {
  const predicates = ['array', 'boolean', 'null', 'number', 'object', 'set', 'string'];
  for (const name of predicates) {
    for (const [value, type] of VALUES) {
      const query = `x := is_${name}(${value})`;
      assert.equal(run(query), bound(query, String(type === name)), query);
    }
  }
});

test('the output argument binds false, a bare false does not hold', () => {
  assert.equal(run('is_number(null, x)'), bound('is_number(null, x)', 'false'));
  assert.equal(run('is_array([1])'), '[{"expressions":[{"text":"is_array([1])","value":true}]}]');
  assert.equal(run('is_array("s")'), '[{"expressions":[{"text":"is_array(\\"s\\")","value":false}]}]');
});

test('values from input and data keep their types', () => {
  const extra = { input: '{"a":[1],"b":{"c":2},"d":null}', data: '{"n":1.0}' };
  assert.equal(run('x := type_name(input.a)', extra), bound('x := type_name(input.a)', '"array"'));
  assert.equal(run('x := is_object(input.b)', extra), bound('x := is_object(input.b)', 'true'));
  assert.equal(run('x := is_null(input.d)', extra), bound('x := is_null(input.d)', 'true'));
  assert.equal(run('x := is_number(data.n)', extra), bound('x := is_number(data.n)', 'true'));
});
