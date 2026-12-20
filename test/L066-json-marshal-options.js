// L066-json-marshal-options: json.marshal_with_options (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's;
// the first test replays examples/L066-json-marshal-options.json's nine cases in query form.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const call = (value, options, strict = false) =>
  JSON.parse(rego({ query: `json.marshal_with_options(${value}, ${options})`, strict }))[0]?.expressions[0].value;
const viaInput = (options, strict = true) =>
  rego({ query: 'x := json.marshal_with_options([1], input)', input: options, strict });

test('the nine example cases', () => {
  const nums = '[1234500000 + 67890, 1e6 * 2, 1e109 / 1e100]';
  assert.equal(call(nums, '{"indent": "  "}'), '[\n  1234567890,\n  2000000,\n  1000000000\n]');
  assert.equal(call(nums, '{}'), '[1234567890,2000000,1000000000]');
  assert.equal(call(nums, '{"pretty": true}'), '[\n\t1234567890,\n\t2000000,\n\t1000000000\n]');
  assert.equal(call(nums, '{"pretty": false, "prefix": "NO!", "indent": "BAD!"}'), '[1234567890,2000000,1000000000]');
  assert.equal(call(nums, '{"prefix": "JSON => "}'),
    'JSON => [\nJSON => \t1234567890,\nJSON => \t2000000,\nJSON => \t1000000000\nJSON => ]');
  assert.equal(call('{"foo": "bar", "bar": "baz"}', '{"prefix": "JSON => "}'),
    'JSON => {\nJSON => \t"bar": "baz",\nJSON => \t"foo": "bar"\nJSON => }');
  assert.equal(call('[]', '{"indent": "    ", "prefix": "---"}'), '---[]');
  assert.equal(call('[[[[[[[]]]]]]]', '{"indent": "    "}'),
    '[\n    [\n        [\n            [\n                [\n                    [\n                        []\n                    ]\n                ]\n            ]\n        ]\n    ]\n]');
  assert.throws(() => call('[]', '{"indent": "    ", "include_winning_lottery_numbers": true}', true),
    (e) => e.code === 'eval_type_error' && e.message.includes('object contained unknown key "include_winning_lottery_numbers"'));
});

test('prefix alone, indent alone, pretty false with indent, scalars, nested empties', () => {
  assert.equal(call('[1]', '{"prefix": "> "}'), '> [\n> \t1\n> ]');
  assert.equal(call('{"a": 1}', '{"indent": ".."}'), '{\n.."a": 1\n}');
  assert.equal(call('[1, 2]', '{"pretty": false, "indent": "  "}'), '[1,2]');
  assert.equal(call('42', '{"prefix": "P", "indent": "  "}'), 'P42');
  assert.equal(call('"hi"', '{"pretty": true}'), '"hi"');
  assert.equal(call('null', '{"prefix": "P"}'), 'Pnull');
  assert.equal(call('{"a": [], "b": {}, "c": [[]]}', '{"indent": "  "}'),
    '{\n  "a": [],\n  "b": {},\n  "c": [\n    []\n  ]\n}');
  assert.equal(call('{"a": {"b": [1, {"c": 2}]}}', '{"prefix": "-", "indent": " "}'),
    '-{\n- "a": {\n-  "b": [\n-   1,\n-   {\n-    "c": 2\n-   }\n-  ]\n- }\n-}');
  assert.equal(call('{[1]: 2}', '{"pretty": true}'), '{\n\t"[1]": 2\n}');
  assert.equal(call('{"z", "y"}', '{"indent": "  "}'), '[\n  "y",\n  "z"\n]');
});

test('string contents are never indented or respaced', () => {
  assert.equal(call('["a\\nb{c},d:e\\"f\\\\"]', '{"indent": "  "}'), '[\n  "a\\nb{c},d:e\\"f\\\\"\n]');
  assert.equal(call('{"k\\n{": "v]"}', '{"pretty": true}'), '{\n\t"k\\n{": "v]"\n}');
});

test('invalid options: strict throws eval_type_error, non-strict is undefined', () => {
  for (const bad of ['{"bogus": true}', '{"pretty": "yes"}', '{"prefix": 1}', '{"indent": null}', '"x"', '5', '[1]']) {
    assert.throws(() => viaInput(bad), (e) => e.code === 'eval_type_error', bad);
    assert.equal(viaInput(bad, false), '[]', bad);
  }
  assert.throws(() => viaInput('{"bogus": true}'), /object contained unknown key "bogus"/);
  assert.throws(() => viaInput('"x"'), /operand 2 must be object but got string/);
});
