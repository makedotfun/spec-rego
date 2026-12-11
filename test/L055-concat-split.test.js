// L055-concat-split: concat, split, strings.split_n (DESIGN.md "Builtins", "Where OPA v1.23.0 decides").
// Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, extra = {}) => rego({ query, ...extra });
const value = (query, extra) => JSON.parse(run(query, extra))[0].expressions[0].value;

test('concat joins an array in order and a set in value order', () => {
  assert.equal(value('concat("-", ["a", "b", "c"])'), 'a-b-c');
  assert.equal(value('concat("-", {"c", "a", "b"})'), 'a-b-c');
  assert.equal(value('concat("", [])'), '');
  assert.equal(value('concat("-", set())'), '');
});

test('split cuts at every delimiter, the empty one between code points', () => {
  assert.deepEqual(value('split("a.b.c", ".")'), ['a', 'b', 'c']);
  assert.deepEqual(value('split("abc", "")'), ['a', 'b', 'c']);
  assert.deepEqual(value('split("", ".")'), ['']);
  assert.deepEqual(value('split("", "")'), []);
  assert.deepEqual(value('split("aXXbXXc", "XX")'), ['a', 'b', 'c']);
});

test('strings.split_n keeps the first n pieces, or the last |n|', () => {
  assert.deepEqual(value('strings.split_n("a.b.c.d", ".", 2)'), ['a', 'b']);
  assert.deepEqual(value('strings.split_n("a.b.c.d", ".", -2)'), ['c', 'd']);
  assert.deepEqual(value('strings.split_n("a.b.c.d", ".", 0)'), []);
  assert.deepEqual(value('strings.split_n("a.b.c.d", ".", 10)'), ['a', 'b', 'c', 'd']);
  assert.deepEqual(value('strings.split_n("abc", "", -5)'), ['a', 'b', 'c']);
});

test('a wrongly typed operand is undefined, and an error when strict', () => {
  assert.equal(run('concat("-", input.xs) = x', { input: '{"xs": ["a", 1]}' }), '[]');
  assert.throws(() => run('strings.split_n("a.b", ".", input.n) = x', { input: '{"n": 1.5}', strict: true }), (err) => {
    assert.deepEqual([err.name, err.code], ['RegoError', 'eval_type_error']);
    return true;
  });
});
