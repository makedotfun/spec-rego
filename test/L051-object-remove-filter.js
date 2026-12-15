// L051-object-remove-filter: top-level keys only; keys as set, array, or object (values ignored).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';
const run = (q, opts = {}) => JSON.parse(rego({ query: q, ...opts })).map((r) => r.bindings.x);
const remove = (a, b, opts) => run(`x = object.remove(${a}, ${b})`, opts);
const filter = (a, b, opts) => run(`x = object.filter(${a}, ${b})`, opts);

test('remove drops listed top-level keys, filter keeps only them', () => {
  assert.deepEqual(remove('{"a":1,"b":{"c":3}}', '{"a"}'), [{ b: { c: 3 } }]);
  assert.deepEqual(filter('{"a":{"b":{"c":7,"d":8}},"e":9}', '{"a"}'), [{ a: { b: { c: 7, d: 8 } } }]);
  assert.deepEqual(remove('{"a":1,"b":2,"c":3}', '{"a","c"}'), [{ b: 2 }]);
  assert.deepEqual(filter('{"a":1,"b":2,"c":3}', '{"a","c"}'), [{ a: 1, c: 3 }]);
  // No nesting: a listed key takes its whole value with it, and unlisted nested keys are untouched.
  assert.deepEqual(remove('{"a":{"b":1},"x":2}', '{"b"}'), [{ a: { b: 1 }, x: 2 }]);
  assert.deepEqual(filter('{"a":{"b":1},"x":2}', '{"b"}'), [{}]);
});

test('keys as array or object; object values ignored, only top-level keys count', () => {
  assert.deepEqual(remove('{"a":1,"b":2,"d":4}', '["d","b","b"]'), [{ a: 1 }]);
  assert.deepEqual(filter('{"a":1,"b":2,"e":9}', '["a","e"]'), [{ a: 1, e: 9 }]);
  assert.deepEqual(remove('{"a":1,"b":2,"d":4}', '{"b":1,"d":""}'), [{ a: 1 }]);
  assert.deepEqual(filter('{"a":1,"b":2,"e":9}', '{"a":"foo","e":""}'), [{ a: 1, e: 9 }]);
  assert.deepEqual(remove('{"a":{"b":{"c":2}},"x":123}', '{"a":{"b":{"foo":"bar"}}}'), [{ x: 123 }]);
  assert.deepEqual(filter('{"a":{"b":1},"x":2}', '{"a":{"b":1}}'), [{ a: { b: 1 } }]);
});

test('empty and missing keys', () => {
  for (const keys of ['set()', '[]', '{}']) {
    assert.deepEqual(remove('{"a":1}', keys), [{ a: 1 }]);
    assert.deepEqual(filter('{"a":1}', keys), [{}]);
  }
  assert.deepEqual(remove('{}', '{"a","b"}'), [{}]);
  assert.deepEqual(filter('{}', '{"a"}'), [{}]);
  assert.deepEqual(remove('{"a":1}', '{"z"}'), [{ a: 1 }]);
  assert.deepEqual(filter('{"a":1}', '{"z"}'), [{}]);
});

test('non-string keys match by value, arrays are keys not paths', () => {
  assert.deepEqual(run('x = object.remove({"a":1, [7]:2}, {[7]}) == {"a":1}'), [true]);
  assert.deepEqual(run('x = object.filter({"a":1, [7]:2}, {[7]}) == {[7]:2}'), [true]);
  assert.deepEqual(run('x = object.remove({1:"a", true:"b", null:"c"}, {1, null}) == {true:"b"}'), [true]);
  assert.deepEqual(run('x = object.filter({{"k":1}:"a", {1,2}:"b"}, {{1,2}}) == {{1,2}:"b"}'), [true]);
  // ["a","b"] as a listed key names the array key itself, not a nested path.
  assert.deepEqual(remove('{"a":{"b":1}}', '[["a","b"]]'), [{ a: { b: 1 } }]);
  assert.deepEqual(run('x = object.filter({["a","b"]:1, "a":2}, [["a","b"]]) == {["a","b"]:1}'), [true]);
});

test('type errors strict, undefined otherwise, operand 1 checked first', () => {
  assert.deepEqual(run('x = object.remove(input, {"a"})', { input: '[1]' }), []);
  assert.deepEqual(run('x = object.filter({"a":1}, input)', { input: '"s"' }), []);
  for (const [q, input, msg] of [
    ['x = object.remove(input, {"a"})', '[1]', 'object.remove: operand 1 must be object but got array'],
    ['x = object.filter(input, {"a"})', 'false', 'object.filter: operand 1 must be object but got boolean'],
    ['x = object.remove(input, input)', '"s"', 'object.remove: operand 1 must be object but got string'],
    ['x = object.remove({"a":1}, input)', '"s"', 'object.remove: operand 2 must be one of {object, set, array} but got string'],
    ['x = object.filter({"a":1}, input)', '22', 'object.filter: operand 2 must be one of {object, set, array} but got number'],
    ['x = object.filter({"a":1}, input)', 'null', 'object.filter: operand 2 must be one of {object, set, array} but got null'],
  ]) {
    assert.throws(() => run(q, { strict: true, input }), (e) => e.code === 'eval_type_error' && e.message === msg);
  }
});
