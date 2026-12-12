// L050-object-get-keys: object.get (a key or a path), object.keys (DESIGN.md "Leaves", "Builtins").
// Expected outcomes are OPA v1.23.0's: the public cases in examples/L050-object-get-keys.json (objectget and
// objectkeys) and topdown/object.go's builtinObjectGet/builtinObjectKeys. Values are built with the core helpers
// (objectOf, arrayOf, setOf, num) and checked both through the registered builtin functions and end to end
// through rego(), where a builtin error leaves the call undefined unless strict.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../../src/index.js';
import { LEAF, register } from '../../src/builtins/object-get-keys.js';
import * as coreRegistry from '../../src/core/registry.js';
import { builtinOf } from '../../src/core/registry.js';
import { num } from '../../src/core/number.js';
import { arrayOf, objectOf, setOf } from '../../src/core/value.js';

const get = builtinOf('object.get').fn;
const keysFn = builtinOf('object.keys').fn;
const callGet = (object, key, fallback) => get([object, key, fallback], { name: 'object.get', ctx: null });
const callKeys = (object) => keysFn([object], { name: 'object.keys', ctx: null });

const obj = (pairs) => objectOf(pairs);
const bindings = (query, extra = {}) => JSON.parse(rego({ query, ...extra })).map((row) => row.bindings ?? {});

function evalTypeError(fn, args, name, got) {
  assert.throws(
    () => fn(args, { name, ctx: null }),
    (err) => err.name === 'RegoError' && err.code === 'eval_type_error'
      && err.message === `${name}: operand 1 must be object but got ${got}`,
  );
}

test('object.get: hit and miss by a single key', () => {
  const inner = obj([['b', 'c']]);
  assert.equal(callGet(obj([['a', 'b']]), 'a', 'c'), 'b');
  assert.equal(callGet(obj([['a', 'b']]), 'c', 'c'), 'c');
  assert.deepEqual(callGet(obj([['a', inner]]), 'a', true), inner);
  assert.equal(callGet(obj([['a', inner]]), 'b', true), true);
  // A present null is a hit, not the default.
  assert.equal(callGet(obj([['a', null]]), 'a', 'fallback'), null);
  assert.equal(callGet(obj([]), 'a', 'fallback'), 'fallback');
});

test('object.get: non-string single keys', () => {
  assert.deepEqual(callGet(obj([[num(1), num(2)]]), num(1), num(3)), num(2));
  assert.deepEqual(callGet(obj([[num(1), num(2)]]), num(2), num(3)), num(3));
  // 1 and 1.0 are one key.
  assert.deepEqual(callGet(obj([[num(1), num(2)]]), num('1.0'), num(3)), num(2));
  const mixed = obj([[true, 'yes'], [false, 'no'], [null, 'nil']]);
  assert.equal(callGet(mixed, true, 'fallback'), 'yes');
  assert.equal(callGet(mixed, false, 'fallback'), 'no');
  assert.equal(callGet(mixed, null, 'fallback'), 'nil');
  const objectKey = obj([['a', num(1)]]);
  assert.equal(callGet(obj([[objectKey, 'object-key']]), obj([['a', num(1)]]), 'fallback'), 'object-key');
  const setKey = setOf(['a']);
  assert.equal(callGet(obj([[setKey, 'set-key']]), setOf(['a']), 'fallback'), 'set-key');
  // An array second operand is a path, never a single key, even when the array itself is a key of the object.
  const arrayKey = arrayOf(['a']);
  assert.equal(callGet(obj([[arrayKey, 'array-key']]), arrayOf(['a']), 'fallback'), 'fallback');
});

test('object.get: hit by a path, including the empty path', () => {
  const whole = obj([['a', num(1)]]);
  assert.equal(callGet(whole, arrayOf([]), num(2)), whole);
  assert.deepEqual(callGet(whole, arrayOf(['a']), num(2)), num(1));
  const nested = obj([['a', obj([['b', obj([['c', num(1)]])]])]]);
  assert.deepEqual(callGet(nested, arrayOf(['a', 'b', 'c']), num(2)), num(1));
  // A path step into an array is an integer index.
  const throughArray = obj([['a', obj([['b', arrayOf([obj([['c', num(1)]])])]])]]);
  assert.deepEqual(callGet(throughArray, arrayOf(['a', 'b', num(0), 'c']), num(2)), num(1));
  // A path step into a set that contains the step is the step itself.
  const throughSet = obj([['a', setOf([num(1), num(2)])]]);
  assert.deepEqual(callGet(throughSet, arrayOf(['a', num(2)]), num(9)), num(2));
});

test('object.get: non-string keys inside a path', () => {
  const path = arrayOf([num(1), 'b', arrayOf([num(1), num(2), num(3)])]);
  const value = obj([[num(1), obj([['b', obj([[arrayOf([num(1), num(2), num(3)]), num(1)]])]])]]);
  assert.deepEqual(callGet(value, path, num(2)), num(1));
  const objectStep = obj([[obj([['k', num(1)]]), num(7)]]);
  assert.deepEqual(
    callGet(obj([['a', objectStep]]), arrayOf(['a', obj([['k', num(1)]])]), num(2)),
    num(7),
  );
});

test('object.get: a miss anywhere in a path returns the default', () => {
  assert.deepEqual(callGet(obj([['a', num(1)]]), arrayOf(['b']), num(2)), num(2));
  assert.deepEqual(callGet(obj([['a', obj([['b', num(1)]])]]), arrayOf(['b', 'a']), num(2)), num(2));
  const deep = obj([['a', obj([['b', obj([['c', num(1)]])]])]]);
  assert.deepEqual(callGet(deep, arrayOf(['a', 'b', 'a']), num(2)), num(2));
  // A step into a non-object, non-array, non-set value misses.
  assert.deepEqual(callGet(obj([['a', num(1)]]), arrayOf(['a', 'b']), num(2)), num(2));
  // A string step into an array misses, as does an out-of-range or fractional index.
  const withArray = obj([['a', obj([['b', arrayOf([num(1), num(2), num(3)])]])]]);
  assert.deepEqual(callGet(withArray, arrayOf(['a', 'b', 'a']), num(2)), num(2));
  assert.deepEqual(callGet(withArray, arrayOf(['a', 'b', num(5)]), num(2)), num(2));
  assert.deepEqual(callGet(withArray, arrayOf(['a', 'b', num(-1)]), num(2)), num(2));
  assert.deepEqual(callGet(withArray, arrayOf(['a', 'b', num('1.5')]), num(2)), num(2));
  assert.deepEqual(callGet(obj([['a', setOf([num(1)])]]), arrayOf(['a', num(2)]), num(9)), num(9));
});

test('object.keys: the set of keys of a non-empty and an empty object', () => {
  assert.deepEqual([...callKeys(obj([['a', num(1)], ['b', num(2)]]))], ['a', 'b']);
  assert.deepEqual([...callKeys(obj([[num(1), num(1)], [num(2), num(2)]]))], [num(1), num(2)]);
  assert.deepEqual(
    [...callKeys(obj([[obj([['a', num(1)]]), num(1)], [obj([['b', num(2)]]), num(2)]]))],
    [obj([['a', num(1)]]), obj([['b', num(2)]])],
  );
  assert.deepEqual(
    [...callKeys(obj([[setOf(['a']), num(1)], [setOf(['b']), num(2)]]))],
    [setOf(['a']), setOf(['b'])],
  );
  assert.deepEqual(
    [...callKeys(obj([[arrayOf(['a']), num(1)], [arrayOf(['b']), num(2)]]))],
    [arrayOf(['a']), arrayOf(['b'])],
  );
  const empty = callKeys(obj([]));
  assert.equal(empty.size, 0);
  assert.deepEqual([...empty], []);
  // Keys come back in OPA's compare() order, whatever the spelling of the object.
  assert.deepEqual([...callKeys(obj([['b', num(2)], ['a', num(1)]]))], ['a', 'b']);
});

test('non-object first operands are eval_type_error for both builtins', () => {
  const cases = [
    ['object', 'string'],
    [num(1), 'number'],
    [true, 'boolean'],
    [null, 'null'],
    [arrayOf([]), 'array'],
    [setOf([]), 'set'],
  ];
  for (const [operand, got] of cases) {
    evalTypeError(get, [operand, 'a', num(2)], 'object.get', got);
    evalTypeError(get, [operand, arrayOf(['a']), num(2)], 'object.get', got);
    evalTypeError(keysFn, [operand], 'object.keys', got);
  }
});

test('through rego(): hits bind, paths work, and non-objects are undefined unless strict', () => {
  assert.deepEqual(bindings('x := object.get({"a": "b"}, "a", "c")'), [{ x: 'b' }]);
  assert.deepEqual(bindings('x := object.get({"a": "b"}, "c", "c")'), [{ x: 'c' }]);
  assert.deepEqual(bindings('x := object.get({"a": {"b": 1}}, ["a", "b"], 2)'), [{ x: 1 }]);
  assert.deepEqual(bindings('x := object.get({"a": 1}, [], 2)'), [{ x: { a: 1 } }]);
  assert.deepEqual(bindings('x := object.get({1: 2}, 1, 3)'), [{ x: 2 }]);
  assert.deepEqual(bindings('x := object.keys({"a": 1, "b": 2})'), [{ x: ['a', 'b'] }]);
  assert.deepEqual(bindings('x := object.keys({})'), [{ x: [] }]);

  const getModule = ['package test\np := x if {\n\tx := object.get(input.obj, ["a"], 2)\n}\n'];
  const keysModule = ['package test\np := object.keys(input.obj)\n'];
  const input = '{"obj":"object"}';
  // Not strict: the error is set aside and the call (hence the rule) is undefined, so there are no rows.
  assert.equal(rego({ modules: getModule, query: 'data.test.p = x', input }), '[]');
  assert.equal(rego({ modules: keysModule, query: 'data.test.p = x', input }), '[]');
  // Strict: the first builtin error is the answer, with OPA's message.
  for (const [modules, message] of [
    [getModule, 'object.get: operand 1 must be object but got string'],
    [keysModule, 'object.keys: operand 1 must be object but got string'],
  ]) {
    assert.throws(
      () => rego({ modules, query: 'data.test.p = x', input, strict: true }),
      (err) => err.code === 'eval_type_error' && err.message === message,
    );
  }
});

test('LEAF and register name this leaf and register both builtin names', () => {
  assert.equal(LEAF, 'L050-object-get-keys');
  const seen = new Map();
  register({
    defineBuiltin(name, impl) {
      seen.set(name, impl);
    },
  });
  assert.deepEqual([...seen.keys()].sort(), ['object.get', 'object.keys']);
  assert.deepEqual(seen.get('object.get').fn([obj([['a', num(1)]]), 'a', num(2)], { name: 'object.get', ctx: null }), num(1));
  assert.deepEqual([...seen.get('object.keys').fn([obj([['a', num(1)]])], { name: 'object.keys', ctx: null })], ['a']);
  // No registry, and the core registry this module loaded into, are both no-ops rather than a second definition.
  register();
  register(coreRegistry);
});
