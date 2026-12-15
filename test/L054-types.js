// L054-types: is_array, is_boolean, is_null, is_number, is_object, is_set, is_string and type_name
// (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const input = '{"a":null,"b":true,"c":1,"d":"s","e":[1],"f":{"g":1}}';
const run = (query, extra = {}) => rego({ query, input, data: '{"xs":[1,2]}', ...extra });
const bound = (query, extra) => JSON.parse(run(query, extra)).map((row) => row.bindings?.x);

// [value, its type_name] for one value of every type, empty and nested spellings included.
const VALUES = [
  ['null', 'null'],
  ['true', 'boolean'],
  ['false', 'boolean'],
  ['0', 'number'],
  ['-42.0', 'number'],
  ['123456789012345678901234567890', 'number'],
  ['""', 'string'],
  ['"Hello"', 'string'],
  ['[]', 'array'],
  ['[1, "a", null]', 'array'],
  ['{}', 'object'],
  ['{"a": 1}', 'object'],
  ['{[1]: "a"}', 'object'],
  ['set()', 'set'],
  ['{1, 2, 3}', 'set'],
  ['{{"a": 1}}', 'set'],
];
const NAMES = ['array', 'boolean', 'null', 'number', 'object', 'set', 'string'];

test('each is_* answers for every type, and type_name names it', () => {
  for (const [value, name] of VALUES) {
    const checks = NAMES.map((n) => `is_${n}(${value})`).join(', ');
    const expected = [...NAMES.map((n) => n === name), name];
    assert.deepEqual(bound(`x := [${checks}, type_name(${value})]`), [expected], value);
  }
});

test('the output-argument form binds the answer, true or false', () => {
  assert.deepEqual(bound('is_number(-42.0, x)'), [true]);
  assert.deepEqual(bound('is_number(null, x)'), [false]);
  assert.deepEqual(bound('is_string("Hello", x)'), [true]);
  assert.deepEqual(bound('is_boolean("Hello", x)'), [false]);
  assert.deepEqual(bound('is_array({1, 2, 3}, x)'), [false]);
  assert.deepEqual(bound('is_set({1, 2, 3}, x)'), [true]);
  assert.deepEqual(bound('is_object("foo", x)'), [false]);
  assert.deepEqual(bound('is_null(null, x)'), [true]);
  assert.deepEqual(bound('is_null(true, x)'), [false]);
  assert.deepEqual(bound('type_name({1, 2, 3}, x)'), ['set']);
  // An output argument that does not match the answer leaves the call undefined.
  assert.deepEqual(bound('is_number(1, false); x := 1'), []);
  assert.deepEqual(bound('type_name(1, "string"); x := 1'), []);
  assert.deepEqual(bound('type_name(1, "number"); x := 1'), [1]);
});

test('a false is_* does not hold in a body, and negation sees it', () => {
  const p = (module) => JSON.parse(rego({ modules: [module], query: 'data.test.p = x' }))
    .map((row) => row.bindings?.x);
  assert.deepEqual(p('package test\np if { is_number(1) }\n'), [true]);
  assert.deepEqual(p('package test\np if { is_number("x") }\n'), []);
  assert.deepEqual(p('package test\np if { not is_number("x") }\n'), [true]);
  assert.deepEqual(p('package test\np := x if { x := is_number("x") }\n'), [false]);
  assert.deepEqual(
    p('package test\np contains x if { arr = [true, 1, "Hey", null, [1], {1}, {"a": 1}]; arr[_] = x; is_number(x) }\n'),
    [[1]],
  );
  assert.deepEqual(
    p('package test\np contains x if { arr = [false, 1, "Hey"]; arr[_] = x; is_boolean(x) }\n'),
    [[false]],
  );
});

test('documents, rules, functions and comprehensions hand over their values\' types', () => {
  assert.deepEqual(
    bound('x := [type_name(input.a), type_name(input.b), type_name(input.c), type_name(input.d),'
      + ' type_name(input.e), type_name(input.f), type_name(input), type_name(data), type_name(data.xs)]'),
    [['null', 'boolean', 'number', 'string', 'array', 'object', 'object', 'object', 'array']],
  );
  assert.deepEqual(bound('x := type_name(input) with input as [1, 2]'), ['array']);
  assert.deepEqual(bound('x := [type_name(v) | v := [null, true, 1, "s", [], {}, set()][_]]'),
    [['null', 'boolean', 'number', 'string', 'array', 'object', 'set']]);
  const module = 'package test\nf(v) := type_name(v)\n'
    + 's contains 1\ns contains 2\n'
    + 'p := [f(null), f(s), is_set(s), is_object(s)]\n';
  assert.deepEqual(JSON.parse(rego({ modules: [module], query: 'data.test.p = x' })).map((r) => r.bindings.x),
    [['null', 'set', true, false]]);
});

test('an undefined argument is undefined, never an error, strict or not', () => {
  assert.deepEqual(bound('x := is_number(input.missing)'), []);
  assert.deepEqual(bound('x := type_name(input.missing)', { strict: true }), []);
  assert.deepEqual(bound('x := is_null(input.a)', { strict: true }), [true]);
  // No argument type is refused: the wrong type is false under strict errors too.
  assert.deepEqual(bound('x := [is_array(1), is_object("s"), type_name(true)]', { strict: true }),
    [[false, false, 'boolean']]);
});
