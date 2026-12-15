// L043-count: count over arrays, objects, sets and strings (code points). Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, extra = {}) => rego({ query, ...extra });
const value = (query, extra) => JSON.parse(run(query, extra))[0].expressions[0].value;

test('count of an array, an object and a set is their number of elements', () => {
  assert.equal(value('count([1, 2, 3])'), 3);
  assert.equal(value('count([])'), 0);
  assert.equal(value('count({"a": 1, "b": 2})'), 2);
  assert.equal(value('count({})'), 0);
  assert.equal(value('count({1, 2, 2, 3})'), 3);
  assert.equal(value('count(set())'), 0);
  assert.equal(value('count({[1]: "a", {2}: "b", "c": 3})'), 3);
});

test('count of a string is its number of code points', () => {
  assert.equal(value('count("")'), 0);
  assert.equal(value('count("abcde")'), 5);
  assert.equal(value('count("åäö")'), 3);
  assert.equal(value('count("😀")'), 1);
  assert.equal(value('count("😀a")'), 2);
  assert.equal(value('count("日本語")'), 3);
  assert.equal(value('count("héllo")'), 5);
  assert.equal(value('count("e\\u0301")'), 2);
});

test('count reads its operand from input and data', () => {
  assert.equal(value('count(input.xs)', { input: '{"xs":[1,2,3,4]}' }), 4);
  assert.equal(value('count(data.obj)', { data: '{"obj":{"a":1,"b":2}}' }), 2);
});

test('any other operand is an eval_type_error naming the four types, strict or not', () => {
  for (const [operand, got] of [
    ['null', 'null'],
    ['true', 'boolean'],
    ['5', 'number'],
  ]) {
    const extra = { input: `{"x":${operand}}` };
    assert.throws(
      () => run('count(input.x)', { ...extra, strict: true }),
      (err) => {
        assert.deepEqual(
          [err.name, err.code, err.message],
          [
            'RegoError',
            'eval_type_error',
            `count: operand 1 must be one of {array, object, set, string} but got ${got}`,
          ],
        );
        return true;
      },
    );
    assert.equal(run('count(input.x)', extra), '[]');
  }
});
