import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, extra = {}) => rego({ query, ...extra });
const bound = (text, value) =>
  `[{"bindings":{"x":${value}},"expressions":[{"text":${JSON.stringify(text)},"value":true}]}]`;

test('each is_* answers for its own type and no other', () => {
  assert.equal(run('x := [is_array([]), is_array({}), is_boolean(true), is_null(null)]'),
    bound('x := [is_array([]), is_array({}), is_boolean(true), is_null(null)]', '[true,false,true,true]'));
  assert.equal(run('x := [is_number(1.5), is_object({}), is_set({1}), is_string("s")]'),
    bound('x := [is_number(1.5), is_object({}), is_set({1}), is_string("s")]', '[true,true,true,true]'));
  assert.equal(run('x := is_number(null)'), bound('x := is_number(null)', 'false'));
});

test('type_name names every type', () => {
  const query = 'x := [type_name(null), type_name(true), type_name(1), type_name("s"), '
    + 'type_name([]), type_name({}), type_name({1})]';
  assert.equal(run(query), bound(query,
    '["null","boolean","number","string","array","object","set"]'));
});
