// L057-trim: trim, trim_left, trim_right, trim_prefix, trim_suffix, trim_space (DESIGN.md "Leaves"). Expected
// outcomes are OPA v1.23.0's, which are Go's strings package: a cutset strips each of its code points again and
// again, a prefix or suffix strips once and only when present, and trim_space strips Go's unicode.IsSpace set.
// A wrong operand is an eval_type_error that strict mode raises and non-strict mode leaves undefined.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings?.x);

test('trim strips a cutset from both ends, one end, or not at all', () => {
  assert.deepEqual(bound('x := trim("...foo.bar...", ".")'), ['foo.bar']);
  assert.deepEqual(bound('x := trim("...foo.bar...", ".fr")'), ['oo.ba']);
  assert.deepEqual(bound('x := trim("", ".")'), ['']);
  assert.deepEqual(bound('x := trim("foo", "")'), ['foo']);
  assert.deepEqual(bound('x := trim("¡¡¡foo, bar!!!", "!¡")'), ['foo, bar']);
  assert.deepEqual(bound('x := trim_left("¡¡¡foo, bar!!!", "!¡")'), ['foo, bar!!!']);
  assert.deepEqual(bound('x := trim_right("¡¡¡foo, bar!!!", "!¡")'), ['¡¡¡foo, bar']);
  assert.deepEqual(bound('trim("  foo  ", " ", x)'), ['foo']);
});

test('trim_prefix and trim_suffix strip a whole string once', () => {
  assert.deepEqual(bound('x := trim_prefix("¡¡¡foo, bar!!!", "¡¡¡foo")'), [', bar!!!']);
  assert.deepEqual(bound('x := trim_prefix("aaa", "aa")'), ['a']);
  assert.deepEqual(bound('x := trim_prefix("foo", "bar")'), ['foo']);
  assert.deepEqual(bound('x := trim_prefix("foo", "")'), ['foo']);
  assert.deepEqual(bound('x := trim_suffix("¡¡¡foo, bar!!!", ", bar!!!")'), ['¡¡¡foo']);
  assert.deepEqual(bound('x := trim_suffix("aaa", "aa")'), ['a']);
  assert.deepEqual(bound('x := trim_suffix("foo", "bar")'), ['foo']);
});

test('trim_space strips Go unicode.IsSpace, and only that', () => {
  assert.deepEqual(bound(String.raw`x := trim_space(" \t\n foo, bar \n\t\r\n")`), ['foo, bar']);
  assert.deepEqual(bound('x := trim_space("foo, bar")'), ['foo, bar']);
  const input = JSON.stringify({ v: '\u0085\u00a0\u1680\u2003\u2028foo\u2029\u202f\u205f\u3000' });
  assert.deepEqual(bound('x := trim_space(input.v)', { input }), ['foo']);
  const kept = JSON.stringify({ v: '\ufeff\u200bfoo\u200b\ufeff' });
  assert.deepEqual(bound('x := trim_space(input.v)', { input: kept }), ['\ufeff\u200bfoo\u200b\ufeff']);
});

test('a bad operand errors strictly and is undefined otherwise', () => {
  const cases = [
    ['x := trim(input.n, ".")', 'trim: operand 1 must be string but got number'],
    ['x := trim("foo", input.n)', 'trim: operand 2 must be string but got number'],
    ['x := trim_left(input.n, ".")', 'trim_left: operand 1 must be string but got number'],
    ['x := trim_prefix("foo", input.n)', 'trim_prefix: operand 2 must be string but got number'],
    ['x := trim_space(input.n)', 'trim_space: operand 1 must be string but got number'],
  ];
  for (const [query, message] of cases) {
    const input = '{"n":5}';
    assert.deepEqual(bound(query, { input }), []);
    assert.throws(() => rego({ query, input, strict: true }), {
      name: 'RegoError',
      code: 'eval_type_error',
      message,
    });
  }
});
