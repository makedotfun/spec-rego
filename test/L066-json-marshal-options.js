// L066-json-marshal-options: json.marshal_with_options (DESIGN.md "Leaves"). The options object turns Go's
// encoding/json pretty printing on and shapes it; the encoding itself is Go's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, extra = {}) => rego({ modules: [], query, ...extra });
const value = (query, extra) => JSON.parse(run(query, extra))[0]?.bindings?.x;
const marshal = (v, options) => value(`x := json.marshal_with_options(${v}, ${options})`);

test('the empty options object encodes compactly, prefix or indent alone pretty prints', () => {
  assert.equal(marshal('[1, 2]', '{}'), '[1,2]');
  assert.equal(marshal('[1, 2]', '{"pretty": true}'), '[\n\t1,\n\t2\n]');
  assert.equal(marshal('[1, 2]', '{"indent": "  "}'), '[\n  1,\n  2\n]');
  assert.equal(marshal('[1, 2]', '{"prefix": "P"}'), 'P[\nP\t1,\nP\t2\nP]');
  assert.equal(marshal('[1, 2]', '{"pretty": true, "prefix": "P", "indent": "--"}'), 'P[\nP--1,\nP--2\nP]');
  assert.equal(marshal('[1, 2]', '{"pretty": false, "prefix": "P", "indent": "--"}'), '[1,2]');
  assert.equal(marshal('[1, 2]', '{"indent": ""}'), '[\n1,\n2\n]');
});

test('empty containers stay on one line, nested ones indent per level', () => {
  assert.equal(marshal('[]', '{"prefix": "---", "indent": "    "}'), '---[]');
  assert.equal(marshal('{"a": {}, "b": [[]]}', '{"pretty": true}'), '{\n\t"a": {},\n\t"b": [\n\t\t[]\n\t]\n}');
  assert.equal(marshal('"hi"', '{"prefix": "P: "}'), 'P: "hi"');
});

test('Go string escaping: HTML characters, U+2028, controls', () => {
  assert.equal(marshal('"<a>&"', '{}'), '"\\u003ca\\u003e\\u0026"');
  assert.equal(marshal('"\\u2028\\u2029"', '{}'), '"\\u2028\\u2029"');
  assert.equal(marshal('"a\\nb\\tc\\u0001d\\"e\\\\f"', '{}'), '"a\\nb\\tc\\u0001d\\"e\\\\f"');
});

test('numbers keep their text, sets are arrays in compare order', () => {
  assert.equal(marshal('[1.0, 1e2, -0.5, 123456789012345678901234567890]', '{}'),
    '[1.0,1e2,-0.5,123456789012345678901234567890]');
  assert.equal(marshal('{3, 1, 2}', '{"pretty": true}'), '[\n\t1,\n\t2,\n\t3\n]');
  assert.equal(marshal('set()', '{}'), '[]');
  assert.equal(marshal('[null, true, false]', '{}'), '[null,true,false]');
});

test('object keys in compare order, a non-string key as the string of its encoding', () => {
  assert.equal(marshal('{"foo": "bar", "bar": "baz"}', '{"prefix": "JSON => "}'),
    'JSON => {\nJSON => \t"bar": "baz",\nJSON => \t"foo": "bar"\nJSON => }');
  assert.equal(marshal('{1: "a", [1, 2]: 3, true: null}', '{}'), '{"true":null,"1":"a","[1,2]":3}');
});

test('a bad options object is an eval_type_error, undefined when not strict', () => {
  assert.throws(
    () => run('x := json.marshal_with_options([], {"nope": true})', { strict: true }),
    (err) => err.code === 'eval_type_error'
      && err.message === 'json.marshal_with_options: operand 2 object contained unknown key "nope"',
  );
  assert.equal(run('x := json.marshal_with_options([], {"nope": true})'), '[]');
  const dynamic = (opts) => () => run('x := json.marshal_with_options([], input.opts)',
    { input: JSON.stringify({ opts }), strict: true });
  assert.throws(dynamic('nope'), (err) => err.code === 'eval_type_error'
    && err.message === 'json.marshal_with_options: operand 2 must be object but got string');
  assert.throws(dynamic({ indent: 1 }), (err) => err.code === 'eval_type_error'
    && err.message === 'json.marshal_with_options: operand 2 object key "indent" must be string but got number');
  assert.throws(dynamic({ pretty: 'yes' }), (err) => err.code === 'eval_type_error'
    && err.message === 'json.marshal_with_options: operand 2 object key "pretty" must be boolean but got string');
});
