import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, extra = {}) => rego({ query, ...extra });
const bound = (text, value) =>
  `[{"bindings":{"x":${value}},"expressions":[{"text":${JSON.stringify(text)},"value":true}]}]`;

test('array.concat joins two arrays', () => {
  assert.equal(run('x := array.concat([1, 2], [3])'),
    bound('x := array.concat([1, 2], [3])', '[1,2,3]'));
  assert.throws(
    () => run('x := array.concat({}, [])', { strict: true }),
    (err) => err.code === 'eval_type_error'
      && err.message === 'array.concat: operand 1 must be array but got object',
  );
});

test('array.slice clamps both indices into the array', () => {
  assert.equal(run('x := array.slice([1, 2, 3, 4, 5], 1, 3)'),
    bound('x := array.slice([1, 2, 3, 4, 5], 1, 3)', '[2,3]'));
  assert.equal(run('x := array.slice([1, 2, 3, 4, 5], -1, 2)'),
    bound('x := array.slice([1, 2, 3, 4, 5], -1, 2)', '[1,2]'));
  assert.equal(run('x := array.slice([1, 2, 3], 1000, 2000)'),
    bound('x := array.slice([1, 2, 3], 1000, 2000)', '[]'));
  assert.equal(run('x := array.slice([1, 2, 3, 4, 5], 4, 1)'),
    bound('x := array.slice([1, 2, 3, 4, 5], 4, 1)', '[]'));
});
