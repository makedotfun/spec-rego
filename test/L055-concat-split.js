// L055-concat-split: concat, split, strings.split_n (DESIGN.md "Leaves"). Expected outcomes are
// OPA v1.23.0's: Go's strings.Split for split, and split_n keeping the first or last parts.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const value = (expr) => JSON.parse(rego({ query: `x := ${expr}` }))[0]?.bindings?.x;

test('concat joins arrays and sets of strings', () => {
  assert.equal(value('concat("/", ["", "foo", "bar", "0", "baz"])'), '/foo/bar/0/baz');
  assert.equal(value('concat(",", [])'), '');
  assert.equal(value('concat("", ["f", "o", "o"])'), 'foo');
  assert.equal(value('concat("-", ["only"])'), 'only');
  assert.ok(['1,2,3', '1,3,2', '2,1,3', '2,3,1', '3,1,2', '3,2,1'].includes(value('concat(",", {"1", "2", "3"})')));
});

test('split is Go strings.Split, empty parts kept', () => {
  assert.deepEqual(value('split("foo.bar.baz", ".")'), ['foo', 'bar', 'baz']);
  assert.deepEqual(value('split("foo", ".")'), ['foo']);
  assert.deepEqual(value('split("", ".")'), ['']);
  assert.deepEqual(value('split("a..b", ".")'), ['a', '', 'b']);
  assert.deepEqual(value('split(".a.", ".")'), ['', 'a', '']);
  assert.deepEqual(value('split("test", "")'), ['t', 'e', 's', 't']);
  assert.deepEqual(value('split("", "")'), []);
  assert.deepEqual(value('split("a🍮b", "")'), ['a', '🍮', 'b']);
  assert.deepEqual(value('split("a--b--c", "--")'), ['a', 'b', 'c']);
});

test('strings.split_n keeps the first or last parts and drops the rest', () => {
  assert.deepEqual(value('strings.split_n("a.b.c.d", ".", 2)'), ['a', 'b']);
  assert.deepEqual(value('strings.split_n("a.b.c.d", ".", 1)'), ['a']);
  assert.deepEqual(value('strings.split_n("a.b.c.d", ".", 4)'), ['a', 'b', 'c', 'd']);
  assert.deepEqual(value('strings.split_n("a.b.c.d", ".", 10)'), ['a', 'b', 'c', 'd']);
  assert.deepEqual(value('strings.split_n("a.b.c.d", ".", 0)'), []);
  assert.deepEqual(value('strings.split_n("a.b.c.d", ".", -2)'), ['c', 'd']);
  assert.deepEqual(value('strings.split_n("a.b.c.d", ".", -1)'), ['d']);
  assert.deepEqual(value('strings.split_n("a.b.c.d", ".", -10)'), ['a', 'b', 'c', 'd']);
  assert.deepEqual(value('strings.split_n("abc", ".", 2)'), ['abc']);
  assert.deepEqual(value('strings.split_n("", ".", 2)'), ['']);
  assert.deepEqual(value('strings.split_n("abc", "", 2)'), ['a', 'b']);
  assert.deepEqual(value('strings.split_n("abc", "", -2)'), ['b', 'c']);
  assert.deepEqual(value('strings.split_n("a.b", ".", 2.0)'), ['a', 'b']);
});

test('operand type errors, in OPA words, strict and not', () => {
  const strict = (query, input) => () => rego({ query, input, strict: true });
  assert.throws(
    strict('x := strings.split_n("a.b.c", ".", 1.5)'),
    (e) => e.code === 'eval_type_error'
      && e.message === 'strings.split_n: operand 3 must be integer number but got floating-point number',
  );
  assert.throws(
    strict('x := split(input.a, ".")', '{"a":1}'),
    (e) => e.code === 'eval_type_error' && e.message === 'split: operand 1 must be string but got number',
  );
  assert.throws(
    strict('x := concat(",", input.a)', '{"a":["a",1]}'),
    (e) => e.code === 'eval_type_error'
      && e.message === 'concat: operand 2 must be array of strings but got array containing number',
  );
  assert.deepEqual(JSON.parse(rego({ query: 'x := strings.split_n("a.b", ".", 1.5)' })), []);
});
