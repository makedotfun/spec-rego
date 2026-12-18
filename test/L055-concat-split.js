// L055-concat-split: concat, split, strings.split_n.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const evalX = (query, extra = {}) => JSON.parse(rego({ query, ...extra }))[0].bindings.x;

test('concat joins arrays and sets of strings and rejects non-string elements', () => {
  assert.equal(evalX('x := concat("/", ["", "foo", "bar"])'), '/foo/bar');
  assert.equal(evalX('x := concat(",", {"b", "a", "c"})'), 'a,b,c');
  assert.equal(evalX('x := concat("-", [])'), '');
  assert.throws(
    () => rego({ query: 'x := concat("-", input.v)', input: '{"v":["a",1]}', strict: true }),
    (err) => err.code === 'eval_type_error' && err.message === 'concat: operand 2 must be array of strings but got array containing number',
  );
});

test('split and strings.split_n handle delimiters, empty delimiter unicode, and positive/negative n', () => {
  assert.deepEqual(evalX('x := split("a.b.c", ".")'), ['a', 'b', 'c']);
  assert.deepEqual(evalX('x := split("a😀b", "")'), ['a', '😀', 'b']);
  assert.deepEqual(evalX('x := split("", "")'), []);
  assert.deepEqual(evalX('x := strings.split_n("a.b.c.d", ".", 2)'), ['a', 'b']);
  assert.deepEqual(evalX('x := strings.split_n("a.b.c.d", ".", -2)'), ['c', 'd']);
  assert.deepEqual(evalX('x := strings.split_n("a.b.c.d", ".", 0)'), []);
  assert.throws(
    () => rego({ query: 'x := strings.split_n("a.b", ".", input.n)', input: '{"n":1.5}', strict: true }),
    (err) => err.code === 'eval_type_error'
      && err.message === 'strings.split_n: operand 3 must be integer number but got floating-point number',
  );
});
