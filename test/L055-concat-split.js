import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

function values(expression, input, strict = true) {
  const query = `result = ${expression}`;
  return JSON.parse(rego({ query, input, strict })).map(row => row.bindings.result);
}

test('concat preserves array order and multiplicity, but uses sorted unique set elements', () => {
  assert.deepEqual(values('concat("::", ["", "z", "z", "a", ""])'), ['::z::z::a::']);
  assert.deepEqual(values('concat(",", {"🐬", "Ｏ", "b", "b"})'), ['b,Ｏ,🐬']);
  assert.deepEqual(values('concat("/", [])'), ['']);
  assert.deepEqual(values('concat(" ", set())'), ['']);
});

test('split treats punctuation literally and retains boundary and adjacent fields', () => {
  assert.deepEqual(values('split(".*a.*.*b.*", ".*")'), [['', 'a', '', 'b', '']]);
  assert.deepEqual(values('split("", "x")'), [['']]);
  assert.deepEqual(values('split("", "")'), [[]]);
  assert.deepEqual(values('split("🐚é", "")'), [['🐚', 'e', '\u0301']]);
});

test('signed limits select complete fields from either end of the same split', () => {
  const fields = (n) => values('strings.split_n("aaabaaaa", "aa", input)', n);
  assert.deepEqual(fields('2.00'), [['', 'ab']]);
  assert.deepEqual(fields('-3'), [['ab', '', '']]);
  assert.deepEqual(fields('-0'), [[]]);
  assert.deepEqual(values('strings.split_n("𐀀🐧x", "", -2)'), [['🐧', 'x']]);
  assert.deepEqual(values('strings.split_n("𐀀🐧x", "", 1)'), [['𐀀']]);
});

test('split_n checks decimal spelling and range before converting the limit', () => {
  const expr = 'strings.split_n("x.y", ".", input)';
  for (const valid of ['4294967296', '9223372036854775807', '-9223372036854775808', '-2.00000000000000000']) {
    assert.deepEqual(values(expr, valid), [['x', 'y']]);
  }
  for (const bad of ['1.2', '2e0', '9223372036854775808', '-9223372036854775809', '2.000000000000000000']) {
    assert.throws(() => values(expr, bad), {
      code: 'eval_type_error',
      message: 'strings.split_n: operand 3 must be integer number but got floating-point number',
    });
  }
});

test('operand failures name the collection, element or scalar and obey strict mode', () => {
  const checks = [
    ['concat(input, [])', 'null', 'concat: operand 1 must be string but got null'],
    ['concat("", input)', '{}', 'concat: operand 2 must be one of {set, array} but got object'],
    ['concat("", input)', '[1]', 'concat: operand 2 must be array of strings but got array containing number'],
    ['concat("", {"ok", input})', 'false', 'concat: operand 2 must be set of strings but got set containing boolean'],
    ['split(input, input)', '[]', 'split: operand 1 must be string but got array'],
    ['strings.split_n("", input, 0)', 'null', 'strings.split_n: operand 2 must be string but got null'],
    ['strings.split_n("", "", input)', '"1"', 'strings.split_n: operand 3 must be number but got string'],
  ];
  for (const [expr, input, message] of checks) {
    assert.deepEqual(values(expr, input, false), []);
    assert.throws(() => values(expr, input), { code: 'eval_type_error', message });
  }
});
