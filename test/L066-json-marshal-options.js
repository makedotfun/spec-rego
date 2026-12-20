// Self-tests for L066-json-marshal-options against the local harness core.
// Run: node test/L066-json-marshal-options.js
import assert from 'node:assert/strict';

import { builtinOf } from '../src/core/registry.js';
import { RegoNumber, arrayOf, objectOf, setOf } from '../src/core/value.js';
import '../src/builtins/json-marshal-options.js';

const fn = builtinOf('json.marshal_with_options').fn;
const num = (text) => new RegoNumber(text);
const obj = (pairs) => objectOf(pairs);
const opts = (pairs) => objectOf(pairs);

let passed = 0;
let failed = 0;
function check(name, run) {
  try {
    run();
    passed += 1;
  } catch (err) {
    failed += 1;
    console.error(`FAIL ${name}: ${err.message}`);
  }
}
const eq = (name, value, options, expected) =>
  check(name, () => assert.equal(fn([value, options]), expected));
const throws = (name, value, options, code, messagePart) =>
  check(name, () => {
    try {
      fn([value, options]);
    } catch (err) {
      assert.equal(err.name, 'RegoError');
      assert.equal(err.code, code);
      assert.ok(err.message.includes(messagePart), `message ${JSON.stringify(err.message)} lacks ${JSON.stringify(messagePart)}`);
      return;
    }
    assert.fail('did not throw');
  });

const nums = arrayOf([num('1234567890'), num('2000000'), num('1000000000')]);

// Option combinations (the shapes OPA's own cases exercise, own values).
eq('empty options is compact', nums, opts([]), '[1234567890,2000000,1000000000]');
eq('explicit indent implies pretty', nums, opts([['indent', '  ']]),
  '[\n  1234567890,\n  2000000,\n  1000000000\n]');
eq('pretty true defaults to tab indent', nums, opts([['pretty', true]]),
  '[\n\t1234567890,\n\t2000000,\n\t1000000000\n]');
eq('pretty false beats prefix and indent', nums,
  opts([['pretty', false], ['prefix', 'NO!'], ['indent', 'BAD!']]),
  '[1234567890,2000000,1000000000]');
eq('prefix alone implies pretty, tab indent, prefix on first line', nums,
  opts([['prefix', 'JSON => ']]),
  'JSON => [\nJSON => \t1234567890,\nJSON => \t2000000,\nJSON => \t1000000000\nJSON => ]');
eq('object pretty: sorted keys, colon space', obj([['foo', 'bar'], ['bar', 'baz']]),
  opts([['prefix', 'JSON => ']]),
  'JSON => {\nJSON => \t"bar": "baz",\nJSON => \t"foo": "bar"\nJSON => }');
eq('empty array with prefix and indent', arrayOf([]),
  opts([['indent', '    '], ['prefix', '---']]), '---[]');
eq('deep nesting indents per level',
  arrayOf([arrayOf([arrayOf([arrayOf([])])])]), opts([['indent', '    ']]),
  '[\n    [\n        [\n            []\n        ]\n    ]\n]');
throws('unknown option key', arrayOf([]),
  opts([['indent', '    '], ['include_winning_lottery_numbers', true]]),
  'eval_type_error', 'object contained unknown key "include_winning_lottery_numbers"');

// Scalars and compact encoding.
eq('null compact', null, opts([]), 'null');
eq('true compact', true, opts([]), 'true');
eq('string compact', 'hi', opts([]), '"hi"');
eq('number keeps written text', num('1.50'), opts([]), '1.50');
eq('number exponent text kept', num('1e3'), opts([]), '1e3');
eq('big integer text kept', num('123456789012345678901234567890'), opts([]),
  '123456789012345678901234567890');
eq('scalar with prefix', num('42'), opts([['prefix', '>> ']]), '>> 42');
eq('scalar pretty no prefix', 'x', opts([['pretty', true]]), '"x"');
eq('empty object pretty', obj([]), opts([['pretty', true]]), '{}');
eq('empty object prefix', obj([]), opts([['prefix', '--']]), '--{}');
eq('nested empty containers pretty', obj([['a', arrayOf([])], ['b', obj([])]]),
  opts([['indent', ' ']]), '{\n "a": [],\n "b": {}\n}');

// Go string escaping.
eq('html chars escaped', '<a> & </a>', opts([]), '"\\u003ca\\u003e \\u0026 \\u003c/a\\u003e"');
eq('quote and backslash escaped', 'a"b\\c', opts([]), '"a\\"b\\\\c"');
eq('control chars escaped', 'a\nb\tc', opts([]), '"a\\nb\\tc"');
eq('U+2028 escaped', 'a\u2028b', opts([]), '"a\\u2028b"');
eq('U+2029 escaped', 'a\u2029b', opts([]), '"a\\u2029b"');
eq('unicode kept as-is', 'héllo', opts([]), '"héllo"');

// Sets and non-string keys.
eq('set is array in given order', setOf([num('1'), num('2')]), opts([]), '[1,2]');
eq('set pretty', setOf(['a', 'b']), opts([['indent', '  ']]), '[\n  "a",\n  "b"\n]');
eq('number key stringified', obj([[num('1'), 'a']]), opts([]), '{"1":"a"}');
eq('boolean key stringified', obj([[true, 'a']]), opts([]), '{"true":"a"}');
eq('null key stringified', obj([[null, 'a']]), opts([]), '{"null":"a"}');
eq('array key stringified compact', obj([[arrayOf([num('1'), 'x']), 'a']]), opts([]),
  '{"[1,\\"x\\"]":"a"}');
eq('keys sorted by code point', obj([['z', num('1')], ['é', num('2')], ['a', num('3')]]),
  opts([]), '{"a":3,"z":1,"é":2}');
eq('mixed keys sorted by stringified form',
  obj([[num('2'), 'b'], ['10', 'a'], [num('1'), 'c']]), opts([]),
  '{"1":"c","10":"a","2":"b"}');

// Indent and prefix details.
eq('empty indent still breaks lines', arrayOf([num('1'), num('2')]),
  opts([['indent', '']]), '[\n1,\n2\n]');
eq('empty prefix implies pretty', arrayOf([num('1')]), opts([['prefix', '']]),
  '[\n\t1\n]');
eq('pretty true with explicit indent and prefix', obj([['a', num('1')]]),
  opts([['pretty', true], ['indent', '--'], ['prefix', '>']]),
  '>{\n>--"a": 1\n>}');
eq('nested object in array pretty',
  arrayOf([obj([['a', arrayOf([num('1')])]])]), opts([['indent', '  ']]),
  '[\n  {\n    "a": [\n      1\n    ]\n  }\n]');

// Option errors.
throws('options not an object', num('1'), 'pretty', 'eval_type_error',
  'json.marshal_with_options: operand 2 must be object but got string');
throws('pretty not boolean', num('1'), opts([['pretty', 'yes']]), 'eval_type_error',
  'object contained key "pretty" with value of type string, expected boolean');
throws('indent not string', num('1'), opts([['indent', num('2')]]), 'eval_type_error',
  'object contained key "indent" with value of type number, expected string');
throws('prefix not string', num('1'), opts([['prefix', true]]), 'eval_type_error',
  'object contained key "prefix" with value of type boolean, expected string');
throws('non-string option key', num('1'), opts([[num('1'), true]]), 'eval_type_error',
  'object contained unknown key 1');
throws('unknown key beats nothing else', num('1'),
  opts([['pretty', true], ['bogus', null]]), 'eval_type_error',
  'object contained unknown key "bogus"');

console.log(`L066 self-tests: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
