// L054-types: the type predicates and type_name over every Rego value kind.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query) => rego({ query });
const bound = (text, value) =>
  `[{"bindings":{"x":${value}},"expressions":[{"text":${JSON.stringify(text)},"value":true}]}]`;

test('each predicate answers only its own type', () => {
  assert.equal(run('x := is_array([1])'), bound('x := is_array([1])', 'true'));
  assert.equal(run('x := is_array({1, 2})'), bound('x := is_array({1, 2})', 'false'));
  assert.equal(run('x := is_boolean(false)'), bound('x := is_boolean(false)', 'true'));
  assert.equal(run('x := is_null(null)'), bound('x := is_null(null)', 'true'));
  assert.equal(run('x := is_number(1.5)'), bound('x := is_number(1.5)', 'true'));
  assert.equal(run('x := is_number("1")'), bound('x := is_number("1")', 'false'));
  assert.equal(run('x := is_object({"a": 1})'), bound('x := is_object({"a": 1})', 'true'));
  assert.equal(run('x := is_set({1, 2})'), bound('x := is_set({1, 2})', 'true'));
  assert.equal(run('x := is_string("s")'), bound('x := is_string("s")', 'true'));
});

test('type_name names every kind', () => {
  const query = 'x := [type_name(null), type_name(true), type_name(1), type_name("s"), '
    + 'type_name([]), type_name({}), type_name(set())]';
  assert.equal(
    run(query),
    bound(query, '["null","boolean","number","string","array","object","set"]'),
  );
});
