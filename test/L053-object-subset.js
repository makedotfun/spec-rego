import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';
import { num } from '../src/core/number.js';
import { builtinOf } from '../src/core/registry.js';
import { arrayOf, objectOf, setOf } from '../src/core/value.js';

const subset = (whole, part) => builtinOf('object.subset').fn([whole, part]);
const box = (value) => objectOf([['v', value]]);

test('query distinguishes a present null from a missing field', () => {
  const query = 'a = object.subset(input, {"x":null}); b = object.subset(input, {"y":null})';
  assert.deepEqual(JSON.parse(rego({ query, input: '{"x":null}' }))[0].bindings, { a: true, b: false });
});

test('only object pairs recurse, set and array members need exact values', () => {
  const sup = objectOf([['x', num(1)], ['y', false]]);
  const sub = objectOf([['x', num('1.0')]]);
  assert.equal(subset(box(sup), box(sub)), true);
  assert.equal(subset(box(sub), box(sup)), false);
  assert.equal(subset([sup], [sub]), false);
  assert.equal(subset(setOf([sup]), setOf([sub])), false);
  assert.equal(subset(box(arrayOf([true, false])), box(setOf([true]))), false);
  assert.equal(subset(box(setOf([true, false])), box(setOf([true]))), true);
});

test('partial matches may overlap but array elements must be consecutive', () => {
  assert.equal(subset(box(['a','b','a','b','a','c']), box(['a','b','a','c'])), true);
  assert.equal(subset([num(1), false, null], [num('1e0'), null]), false);
  assert.equal(subset([], []), true);
  assert.equal(subset([true], []), true);
  assert.equal(subset([], [null]), false);
  const many = Array(24000).fill(false);
  assert.equal(subset(many, [...many.slice(0, 11000), true]), false);
});

test('mixed arguments follow the pinned hit-count and empty-array behavior', () => {
  assert.equal(subset([true,true], setOf([true,false])), true);
  assert.equal(subset([null], setOf()), true);
  assert.equal(subset([], setOf()), false);
  assert.equal(subset([false, null], setOf([null, false])), true);
});

test('unsupported operands throw, including two equal scalars', () => {
  for (const pair of [[true,true], [setOf(), []], [{}, null]]) {
    assert.throws(() => subset(...pair), {
      code: 'eval_type_error',
      message: 'object.subset: both arguments object.subset must be of the same type or array and set',
    });
  }
});

test('nested objects do not consume the JavaScript call stack', () => {
  let a = box(null), b = objectOf();
  for (let i = 0; i < 10000; i++) { a = box(a); b = box(b); }
  assert.equal(subset(a, b), true);
});
