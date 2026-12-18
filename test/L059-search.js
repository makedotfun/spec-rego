import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

function results(name, text, needle, strict = false) {
  const query = `x = ${name}(input.text, input.needle)`;
  const input = JSON.stringify({ text, needle });
  return JSON.parse(rego({ query, input, strict })).map(row => row.bindings.x);
}

test('indices preserve overlaps, counts consume whole matches', () => {
  assert.deepEqual(results('indexof_n', 'ababa', 'aba'), [[0, 2]]);
  const text = '🌱e\u0301🐈🐈🐈🐈';
  assert.deepEqual(results('indexof', text, '🐈🐈'), [3]);
  assert.deepEqual(results('indexof_n', text, '🐈🐈'), [[3, 4, 5]]);
  assert.deepEqual(results('strings.count', text, '🐈🐈'), [2]);
  assert.deepEqual(results('strings.count', text, ''), [8]);
});

test('literal matching keeps absent results distinct from undefined', () => {
  assert.deepEqual(results('contains', 'a+b', '+'), [true]);
  assert.deepEqual(results('contains', 'e\u0301', 'é'), [false]);
  assert.deepEqual(results('indexof', '', 'x'), [-1]);
  assert.deepEqual(results('indexof_n', 'ab', 'abc'), [[]]);
  assert.deepEqual(results('strings.count', 'Ä', 'ä'), [0]);
});

test('only index operations reject an empty needle', () => {
  assert.deepEqual(results('contains', '', ''), [true]);
  assert.deepEqual(results('strings.count', '', ''), [1]);
  for (const name of ['indexof', 'indexof_n']) {
    assert.deepEqual(results(name, 'x', ''), []);
    assert.throws(() => results(name, 'x', '', true), {
      code: 'eval_builtin_error', message: `${name}: empty search character`,
    });
  }
});

test('runtime string checks identify the first bad operand', () => {
  for (const name of ['contains', 'indexof', 'indexof_n', 'strings.count']) {
    assert.deepEqual(results(name, null, false), []);
    assert.throws(() => results(name, null, false, true), {
      code: 'eval_type_error', message: `${name}: operand 1 must be string but got null`,
    });
    assert.throws(() => results(name, '', [], true), {
      code: 'eval_type_error', message: `${name}: operand 2 must be string but got array`,
    });
  }
});
