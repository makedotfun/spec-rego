import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const val = (q, strict = false) => JSON.parse(rego({ query: `x := ${q}`, strict }))[0].bindings.x;
const err = (q, input = '"a"') => {
  try { rego({ query: `x := ${q}`, strict: true, input }); } catch (e) { return [e.code, e.message]; }
  return null;
};

test('object.filter keeps named entries whole, object.remove drops them', () => {
  assert.deepEqual(val('object.filter({"a": {"b": {"c": 7, "d": 8}}, "e": 9}, {"a"})'),
    { a: { b: { c: 7, d: 8 } } });
  assert.deepEqual(val('object.remove({"a": 1, "b": {"c": 3}}, {"a"})'), { b: { c: 3 } });
  assert.deepEqual(val('object.filter({"a": 1, "e": 9}, ["e", "a", "a"])'), { a: 1, e: 9 });
  assert.deepEqual(val('object.remove({"a": 1, "e": 9}, ["e", "missing"])'), { a: 1 });
  assert.deepEqual(val('object.filter({"a": 1}, set())'), {});
  assert.deepEqual(val('object.remove({"a": 1}, [])'), { a: 1 });
  assert.deepEqual(val('object.filter({}, {"a"})'), {});
  assert.deepEqual(val('object.remove({}, {"a"})'), {});
});

test('an object key collection names its keys, never its values', () => {
  assert.deepEqual(val('object.filter({"a": 1, "e": 9}, {"a": {"nested": true}})'), { a: 1 });
  assert.deepEqual(val('object.remove({"a": {"b": {"c": 2}}, "x": 123}, {"a": {"b": {"foo": "bar"}}})'),
    { x: 123 });
  assert.deepEqual(val('object.remove({"a": 1, "b": 2}, {})'), { a: 1, b: 2 });
  assert.deepEqual(val('object.filter({"a": 1, "b": 2}, {"b": "a"})'), { b: 2 });
});

test('keys match by value, whatever their type or spelling', () => {
  assert.equal(val('object.filter({"a": 1, [[7]]: 2}, {[[7]]}) == {[[7]]: 2}'), true);
  assert.equal(val('object.remove({"a": 1, [[7]]: 2}, [[[7]]]) == {"a": 1}'), true);
  assert.equal(val('object.filter({1: "one", 2: "two"}, {1.0}) == {1: "one"}'), true);
  assert.equal(val('object.remove({1: "one", "1": "str"}, {"1"}) == {1: "one"}'), true);
  assert.equal(val('object.filter({true: 1, null: 2, {1, 2}: 3}, [null, {2, 1}]) == {null: 2, {1, 2}: 3}'), true);
  assert.equal(val('object.remove({{"k": [1]}: 1, "a": 2}, {{"k": [1.0]}}) == {"a": 2}'), true);
});

test('the source object is left as it was', () => {
  assert.equal(val('object.filter({"a": {"b": 2, "c": 3}}, {"a"}) == {"a": {"b": 2, "c": 3}}'), true);
  assert.equal(val('object.remove({"a": {"b": 2}}, {"a"}) == {}'), true);
});

test('operand errors in OPA words, object checked before keys', () => {
  for (const name of ['object.filter', 'object.remove']) {
    assert.deepEqual(err(`${name}(input, {"a"})`),
      ['eval_type_error', `${name}: operand 1 must be object but got string`]);
    assert.deepEqual(err(`${name}(input, {"a"})`, '[1]'),
      ['eval_type_error', `${name}: operand 1 must be object but got array`]);
    assert.deepEqual(err(`${name}(input, {"a"})`, 'null'),
      ['eval_type_error', `${name}: operand 1 must be object but got null`]);
    assert.deepEqual(err(`${name}({"a": 1}, input)`),
      ['eval_type_error', `${name}: operand 2 must be one of {object, set, array} but got string`]);
    assert.deepEqual(err(`${name}({"a": 1}, input)`, 'true'),
      ['eval_type_error', `${name}: operand 2 must be one of {object, set, array} but got boolean`]);
    assert.deepEqual(err(`${name}(input, input)`, '1'),
      ['eval_type_error', `${name}: operand 1 must be object but got number`]);
  }
});

test('non-strict builtin error is undefined, not a throw', () => {
  assert.deepEqual(JSON.parse(rego({ query: 'x := object.filter(input, {"a"})', strict: false, input: '"a"' })), []);
  assert.deepEqual(JSON.parse(rego({ query: 'x := object.remove({"a": 1}, input)', strict: false, input: '"a"' })), []);
});
