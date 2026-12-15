// L066-json-marshal-options: json.marshal_with_options. Expected outcomes are OPA v1.23.0's: the value written as
// json.marshal writes it, pretty-printed as Go's MarshalIndent when the options ask for it.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const rows = (query, opts = {}) => JSON.parse(rego({ query, ...opts }));
const value = (expr, opts) => rows(`x := ${expr}`, opts)[0]?.bindings?.x;
const viaInput = (expr, x, strict = true) => rego({
  query: `x := ${expr}`,
  input: JSON.stringify({ x }),
  strict,
});

test('empty options and pretty false write compact, whatever else is set', () => {
  assert.equal(value('json.marshal_with_options([1, 2], {})'), '[1,2]');
  assert.equal(value('json.marshal_with_options({"b": 1, "a": [true, null]}, {})'), '{"a":[true,null],"b":1}');
  assert.equal(
    value('json.marshal_with_options([1, 2], {"pretty": false, "prefix": "NO!", "indent": "BAD!"})'),
    '[1,2]',
  );
  assert.equal(value('json.marshal_with_options("hi", {})'), '"hi"');
  assert.equal(value('json.marshal_with_options(null, {})'), 'null');
});

test('indent, prefix, or pretty true turn pretty printing on', () => {
  assert.equal(
    value('json.marshal_with_options([1, 2], {"indent": "  "})'),
    '[\n  1,\n  2\n]',
  );
  assert.equal(
    value('json.marshal_with_options([1, 2], {"pretty": true})'),
    '[\n\t1,\n\t2\n]',
  );
  assert.equal(
    value('json.marshal_with_options({"foo": "bar", "bar": "baz"}, {"prefix": "JSON => "})'),
    'JSON => {\nJSON => \t"bar": "baz",\nJSON => \t"foo": "bar"\nJSON => }',
  );
  assert.equal(
    value('json.marshal_with_options([1, [2]], {"pretty": true, "prefix": "> ", "indent": ".."})'),
    '> [\n> ..1,\n> ..[\n> ....2\n> ..]\n> ]',
  );
  // Presence, not non-emptiness, is what counts; an explicit empty indent is newlines with no indentation.
  assert.equal(value('json.marshal_with_options([1, 2], {"indent": ""})'), '[\n1,\n2\n]');
  assert.equal(value('json.marshal_with_options([1, 2], {"prefix": ""})'), '[\n\t1,\n\t2\n]');
  assert.equal(
    value('json.marshal_with_options([1, 2], {"pretty": true, "indent": ""})'),
    '[\n1,\n2\n]',
  );
});

test('empty composites stay inline; scalars take only the prefix', () => {
  assert.equal(value('json.marshal_with_options([], {"indent": "    ", "prefix": "---"})'), '---[]');
  assert.equal(value('json.marshal_with_options({}, {"pretty": true, "prefix": "---"})'), '---{}');
  assert.equal(value('json.marshal_with_options([[], {}], {"indent": " "})'), '[\n [],\n {}\n]');
  assert.equal(value('json.marshal_with_options(42, {"prefix": "n="})'), 'n=42');
  assert.equal(value('json.marshal_with_options("s", {"prefix": "n="})'), 'n="s"');
  assert.equal(
    value('json.marshal_with_options([[[[[[[]]]]]]], {"indent": "    "})'),
    '[\n    [\n        [\n            [\n                [\n                    [\n                        []\n                    ]\n                ]\n            ]\n        ]\n    ]\n]',
  );
});

test('the value is written as json.marshal writes it', () => {
  // Sets are arrays in compare() order; non-string keys are their JSON text, sorted as strings.
  assert.equal(value('json.marshal_with_options({3, 1, 2}, {})'), '[1,2,3]');
  assert.equal(
    value('json.marshal_with_options({1: "a", "1": "b", true: "c"}, {"indent": " "})'),
    '{\n "1": "b",\n "true": "c"\n}',
  );
  // Numbers keep their text; strings take Go HTML escaping.
  assert.equal(value('json.marshal_with_options([1.0, 1e6, 12345678901234567890], {})'),
    '[1.0,1e6,12345678901234567890]');
  assert.equal(value('json.marshal_with_options("<a> & \\"b\\"", {})'), '"\\u003ca\\u003e \\u0026 \\"b\\""');
  // Braces, commas and colons inside a string are not structure.
  assert.equal(
    value('json.marshal_with_options(["{[,:]}", "a\\nb"], {"indent": "  "})'),
    '[\n  "{[,:]}",\n  "a\\nb"\n]',
  );
});

test('an unknown option key is the eval_type_error, in compare() order', () => {
  assert.throws(
    () => rego({
      query: 'x := json.marshal_with_options([], {"indent": "    ", "include_winning_lottery_numbers": true})',
      strict: true,
    }),
    (err) => err.code === 'eval_type_error'
      && err.message === 'json.marshal_with_options: operand 2 object contained unknown key '
        + '"include_winning_lottery_numbers"',
  );
  assert.equal(
    rego({ query: 'x := json.marshal_with_options([], {"bogus": true})' }),
    '[]',
  );
  // Through a value the type checker cannot see into, including a non-string key.
  assert.throws(
    () => viaInput('json.marshal_with_options([], input.x)', { bogus: 1 }),
    (err) => err.code === 'eval_type_error'
      && err.message.endsWith('object contained unknown key "bogus"'),
  );
});

test('a wrongly typed option or options operand is refused', () => {
  assert.throws(
    () => viaInput('json.marshal_with_options([], input.x)', { pretty: 'yes' }),
    (err) => err.code === 'eval_type_error'
      && err.message === 'json.marshal_with_options: operand 2 object contained key "pretty" '
        + 'of type string, expected boolean',
  );
  assert.throws(
    () => viaInput('json.marshal_with_options([], input.x)', { indent: 2 }),
    (err) => err.message.endsWith('object contained key "indent" of type number, expected string'),
  );
  assert.throws(
    () => viaInput('json.marshal_with_options([], input.x)', 'hi'),
    (err) => err.code === 'eval_type_error'
      && err.message === 'json.marshal_with_options: operand 2 must be object but got string',
  );
  assert.equal(viaInput('json.marshal_with_options([], input.x)', 'hi', false), '[]');
});
