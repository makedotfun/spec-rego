// L065-json-marshal: json.marshal (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's: ast.JSON's
// conversion written by Go's encoding/json Marshal, HTML escaping on.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { marshal } from '../src/builtins/json-marshal.js';
import { num } from '../src/core/number.js';
import { arrayOf, objectOf, setOf } from '../src/core/value.js';
import { rego } from '../src/index.js';

const bound = (query) => JSON.parse(rego({ query }))[0].bindings.x;

test('scalars, and a number keeps its own text', () => {
  assert.equal(marshal(null), 'null');
  assert.equal(marshal(true), 'true');
  assert.equal(marshal(false), 'false');
  assert.equal(marshal(''), '""');
  assert.equal(marshal(num('0')), '0');
  assert.equal(marshal(num('-0')), '-0');
  assert.equal(marshal(num('1.0')), '1.0');
  assert.equal(marshal(num('1e3')), '1e3');
  assert.equal(marshal(num('1.50E-9')), '1.50E-9');
  assert.equal(marshal(num('123456789012345678901234567890')), '123456789012345678901234567890');
  assert.equal(marshal(num('-0.00000000000000000001')), '-0.00000000000000000001');
});

test('strings escape as Go escapes them, HTML escaping on', () => {
  assert.equal(marshal('<a> & </a>'), '"\\u003ca\\u003e \\u0026 \\u003c/a\\u003e"');
  assert.equal(marshal('"quoted" \\ back'), '"\\"quoted\\" \\\\ back"');
  assert.equal(marshal('a\nb\rc\td'), '"a\\nb\\rc\\td"');
  // The other controls have no short escape in Go's JSON: \b, \f and \v are \u00xx too.
  assert.equal(marshal('\b\f\v\0\x1f'), '"\\u0008\\u000c\\u000b\\u0000\\u001f"');
  assert.equal(marshal('a/b'), '"a/b"');
  assert.equal(marshal('\x7f'), '"\x7f"');
  assert.equal(marshal('\u2028\u2029'), '"\\u2028\\u2029"');
  assert.equal(marshal('é \u{1f600} \ufffd \u0085'), '"é \u{1f600} \ufffd \u0085"');
  // A lone surrogate is not valid UTF-8: Go writes \ufffd for it, and only for it.
  assert.equal(marshal('\ud800x\udfff'), '"\\ufffdx\\ufffd"');
  assert.equal(marshal('\ud83d\ude00'), '"\u{1f600}"');
});

test('arrays keep their order, sets are sorted arrays', () => {
  assert.equal(marshal(arrayOf([])), '[]');
  assert.equal(marshal(setOf([])), '[]');
  assert.equal(marshal(arrayOf([num(3), num(1), num(2)])), '[3,1,2]');
  assert.equal(marshal(setOf([num(3), num(1), num(2)])), '[1,2,3]');
  const mixed = setOf([arrayOf([num(1)]), 'a', num(2), true, null, false, objectOf(), setOf([])]);
  assert.equal(marshal(mixed), '[null,false,true,2,"a",[1],{},[]]');
  assert.equal(marshal(arrayOf([setOf([num(2), num(1)]), objectOf([['a', setOf([])]])])), '[[1,2],{"a":[]}]');
});

test('object keys are sorted as strings', () => {
  assert.equal(marshal(objectOf([])), '{}');
  const obj = objectOf([['b', num(1)], ['A', num(2)], ['a', num(3)], ['<', num(4)]]);
  assert.equal(marshal(obj), '{"\\u003c":4,"A":2,"a":3,"b":1}');
  // Keys sort by their own text, not by the escaped text Marshal writes for them.
  assert.equal(marshal(objectOf([['=', num(1)], ['<', num(2)]])), '{"\\u003c":2,"=":1}');
  const wide = objectOf([['\u{10000}', num(1)], ['\ue000', num(2)], ['é', num(3)]]);
  assert.equal(marshal(wide), '{"é":3,"\ue000":2,"\u{10000}":1}');
  const nested = objectOf([['a', objectOf([['z', num(1)], ['y', num(2)]])], ['b', objectOf([])]]);
  assert.equal(marshal(nested), '{"a":{"y":2,"z":1},"b":{}}');
});

test('a non-string key is its JSON text, and collisions keep the later entry', () => {
  const nums = objectOf([[num(2), 'c'], [num(10), 'b'], [num(1), 'a']]);
  assert.equal(marshal(nums), '{"1":"a","10":"b","2":"c"}');
  assert.equal(marshal(objectOf([[num('1.0'), 'a']])), '{"1.0":"a"}');
  assert.equal(marshal(objectOf([[num(1), 'num'], ['1', 'str']])), '{"1":"str"}');
  assert.equal(marshal(objectOf([[true, 'bool'], ['true', 'str'], [null, 'null']])), '{"null":"null","true":"str"}');
  assert.equal(marshal(objectOf([[arrayOf([num(1), num(2)]), 'arr']])), '{"[1,2]":"arr"}');
  assert.equal(marshal(objectOf([[setOf([num(2), num(1)]), 'set']])), '{"[1,2]":"set"}');
  assert.equal(marshal(objectOf([[objectOf([['a', num(1)]]), 'obj']])), '{"{\\"a\\":1}":"obj"}');
  // The key's own text is Go-escaped first, then that text is escaped again as the output key.
  assert.equal(marshal(objectOf([[arrayOf(['<']), 'x']])), '{"[\\"\\\\u003c\\"]":"x"}');
  assert.equal(marshal(objectOf([['<', 'x']])), '{"\\u003c":"x"}');
});

test('a deeply nested value does not run out of call stack', () => {
  let deep = num(1);
  for (let i = 0; i < 5000; i += 1) deep = arrayOf([deep]);
  assert.equal(marshal(deep), `${'['.repeat(5000)}1${']'.repeat(5000)}`);
  let keyed = num(1);
  for (let i = 0; i < 15; i += 1) keyed = objectOf([[keyed, num(1)]]);
  assert.ok(marshal(keyed).startsWith('{"{\\"'));
});

test('json.marshal end to end, in both call forms', () => {
  assert.equal(bound('x := json.marshal([{"foo": {1, 2, 3}}])'), '[{"foo":[1,2,3]}]');
  assert.equal(bound('x := json.marshal([1234500000 + 67890, 1e6 * 2, 1e109 / 1e100])'),
    '[1234567890,2000000,1000000000]');
  assert.equal(bound('json.marshal({"b": 1, "a": 2}, x)'), '{"a":2,"b":1}');
  assert.equal(bound('x := json.marshal("<tag> & \\"text\\"")'), '"\\u003ctag\\u003e \\u0026 \\"text\\""');
  assert.equal(bound('x := json.marshal({1: "a", "1": "b"})'), '{"1":"b"}');
  assert.equal(bound('x := json.marshal([1.0, 1e3, 123456789012345678901234567890])'),
    '[1.0,1e3,123456789012345678901234567890]');
  assert.equal(bound('x := json.marshal(set())'), '[]');
  assert.equal(bound('x := json.marshal(null)'), 'null');
});
