// L054-types: is_array, is_boolean, is_null, is_number, is_object, is_set, is_string, type_name (DESIGN.md
// "Leaves"). Expected outcomes are OPA v1.23.0's, compared as whole result JSON.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query) => rego({ query, strict: true });
const bound = (query) => JSON.parse(run(query)).map((row) => row.bindings?.x);

test('each predicate answers only for its own type', () => {
  assert.deepEqual(bound('x := [is_array([]), is_array({}), is_array(set())]'), [[true, false, false]]);
  assert.deepEqual(bound('x := [is_boolean(true), is_boolean(false), is_boolean(null)]'), [[true, true, false]]);
  assert.deepEqual(bound('x := [is_null(null), is_null(false), is_null(0)]'), [[true, false, false]]);
  assert.deepEqual(bound('x := [is_number(-42.0), is_number(0), is_number("1")]'), [[true, true, false]]);
  assert.deepEqual(bound('x := [is_object({}), is_object([]), is_object(set())]'), [[true, false, false]]);
  assert.deepEqual(bound('x := [is_set({1, 2}), is_set([1, 2]), is_set({})]'), [[true, false, false]]);
  assert.deepEqual(bound('x := [is_string("a"), is_string(null)]'), [[true, false]]);
});

test('type_name names every type', () => {
  assert.deepEqual(
    bound('x := [type_name(null), type_name(true), type_name(100), type_name("a"), type_name([]), type_name({}), type_name(set())]'),
    [['null', 'boolean', 'number', 'string', 'array', 'object', 'set']],
  );
  assert.equal(run('x := type_name({1, 2, 3})'),
    '[{"bindings":{"x":"set"},"expressions":[{"text":"x := type_name({1, 2, 3})","value":true}]}]');
});
