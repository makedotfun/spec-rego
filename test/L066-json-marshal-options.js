// L066-json-marshal-options: json.marshal_with_options (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const input = '{"arr": [1], "badprefix": {"prefix": 5}, "badpretty": {"pretty": "yes"}, "unk": {"nope": true},'
  + ' "unkfirst": {"aaa": 1, "prefix": 5}, "castfirst": {"prefix": 5, "zzz": 1}}';
const marshal = (term, opts) => JSON.parse(rego({ query: `json.marshal_with_options(${term}, ${opts})`, input }))[0].expressions[0].value;

test('without pretty, indent or prefix the text is compact, like json.marshal', () => {
  assert.equal(marshal('{"b": 1, "a": [1.50, {"z", "y"}], "c": null}', '{}'), '{"a":[1.50,["y","z"]],"b":1,"c":null}');
  assert.equal(marshal('[1, 2]', '{"pretty": false, "prefix": "NO!", "indent": "BAD!"}'), '[1,2]');
  assert.equal(marshal('{[1]: 2, 3: 4}', '{}'), '{"3":4,"[1]":2}');
});

test('pretty defaults to a tab; an indent or a prefix alone pretty-prints; the prefix heads every line', () => {
  assert.equal(marshal('[1, 2]', '{"pretty": true}'), '[\n\t1,\n\t2\n]');
  assert.equal(marshal('{"a": 1}', '{"indent": "  "}'), '{\n  "a": 1\n}');
  assert.equal(marshal('{"foo": "bar", "bar": "baz"}', '{"prefix": "JSON => "}'),
    'JSON => {\nJSON => \t"bar": "baz",\nJSON => \t"foo": "bar"\nJSON => }');
  assert.equal(marshal('[]', '{"indent": "    ", "prefix": "---"}'), '---[]');
  assert.equal(marshal('[[[]]]', '{"indent": "--"}'), '[\n--[\n----[]\n--]\n]');
  assert.equal(marshal('{"a": {}}', '{"pretty": true}'), '{\n\t"a": {}\n}');
  assert.equal(marshal('5', '{"prefix": ">>"}'), '>>5');
  assert.equal(marshal('"x"', '{"pretty": true, "prefix": ">>"}'), '>>"x"');
});

test('strings escape as Go\'s HTML-safe encoder does, pretty or not', () => {
  assert.equal(marshal('["<a>&\\u0008\\u000c"]', '{"pretty": true}'), '[\n\t"\\u003ca\\u003e\\u0026\\u0008\\u000c"\n]');
  assert.equal(marshal('"é\\u2028"', '{}'), '"é\\u2028"');
});

function fails(opts, message) {
  assert.throws(() => rego({ query: `x := json.marshal_with_options([1], ${opts})`, input, strict: true }), (err) => {
    assert.deepEqual([err.code, err.message], ['eval_type_error', message]);
    return true;
  });
}

test('the options operand is checked in OPA\'s words, keys in sorted order', () => {
  fails('input.arr', 'json.marshal_with_options: operand 2 must be object but got array');
  fails('input.badprefix', 'json.marshal_with_options: operand 2 key prefix failed cast to string: operand 0 must be string but got number');
  fails('input.badpretty', 'json.marshal_with_options: operand 2 key pretty failed cast to bool');
  fails('input.unk', 'json.marshal_with_options: operand 2 object contained unknown key "nope"');
  fails('input.unkfirst', 'json.marshal_with_options: operand 2 object contained unknown key "aaa"');
  fails('input.castfirst', 'json.marshal_with_options: operand 2 key prefix failed cast to string: operand 0 must be string but got number');
  assert.equal(rego({ query: 'x := json.marshal_with_options([1], input.unk)', input }), '[]');
});

test('a non-string options key fails at its index', () => {
  const query = 'x := json.marshal_with_options([1], object.union({"indent": " "}, {1: "x"}))';
  assert.throws(() => rego({ query, strict: true }), (err) => {
    const want = 'json.marshal_with_options: operand 2 failed to stringify key 1 at index 0: operand 0 must be string but got number';
    assert.deepEqual([err.code, err.message], ['eval_type_error', want]);
    return true;
  });
});
