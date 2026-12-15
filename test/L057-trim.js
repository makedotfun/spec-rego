// L057-trim: trim, trim_left, trim_right, trim_prefix, trim_suffix, trim_space (DESIGN.md "Leaves"). Expected
// outcomes are OPA v1.23.0's: Go's strings.Trim family, with trim_space by Go's unicode.IsSpace.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const value = (expr) => JSON.parse(rego({ query: `x := ${expr}` }))[0]?.bindings?.x;
const esc = (cp) => `\\u${cp.toString(16).padStart(4, '0')}`;

test('trim removes cutset runes from both ends, however often and in any order', () => {
  assert.equal(value('trim("", ".")'), '');
  assert.equal(value('trim("foo.bar...", ".")'), 'foo.bar');
  assert.equal(value('trim("...foo.bar", ".")'), 'foo.bar');
  assert.equal(value('trim("...foo.bar...", ".")'), 'foo.bar');
  assert.equal(value('trim("...foo.bar...", ".fr")'), 'oo.ba');
  assert.equal(value('trim("...foo.bar...", ".o")'), 'foo.bar');
  assert.equal(value('trim("¡¡¡foo, bar!!!", "!¡")'), 'foo, bar');
  assert.equal(value('trim("¡¡¡foo, bar!!!", "i")'), '¡¡¡foo, bar!!!');
  assert.equal(value('trim("ababa", "ab")'), '');
  assert.equal(value('trim("a.b.c", "ac")'), '.b.');
  assert.equal(value('trim("foo", "")'), 'foo');
  assert.equal(value('trim("", "")'), '');
  assert.equal(value('trim("🍮🍮foo🍮", "🍮")'), 'foo');
  assert.equal(value('trim("e\\u0301x\\u0301", "\\u0301")'), 'e\u0301x');
});

test('trim_left and trim_right remove cutset runes from one end only', () => {
  assert.equal(value('trim_left("¡¡¡foo, bar!!!", "!¡")'), 'foo, bar!!!');
  assert.equal(value('trim_left("!!!foo, bar¡¡¡", "¡")'), '!!!foo, bar¡¡¡');
  assert.equal(value('trim_right("¡¡¡foo, bar!!!", "!¡")'), '¡¡¡foo, bar');
  assert.equal(value('trim_right("!!!foo, bar¡¡¡", "!")'), '!!!foo, bar¡¡¡');
  assert.equal(value('trim_left("aabaa", "a")'), 'baa');
  assert.equal(value('trim_right("aabaa", "a")'), 'aab');
  assert.equal(value('trim_left("foo", "")'), 'foo');
  assert.equal(value('trim_right("", "x")'), '');
});

test('trim_prefix and trim_suffix remove the whole affix once, or nothing', () => {
  assert.equal(value('trim_prefix("¡¡¡foo, bar!!!", "¡¡¡foo")'), ', bar!!!');
  assert.equal(value('trim_prefix("¡¡¡foo, bar!!!", "¡¡¡bar")'), '¡¡¡foo, bar!!!');
  assert.equal(value('trim_suffix("¡¡¡foo, bar!!!", ", bar!!!")'), '¡¡¡foo');
  assert.equal(value('trim_suffix("¡¡¡foo, bar!!!", ", foo!!!")'), '¡¡¡foo, bar!!!');
  assert.equal(value('trim_prefix("aaa", "a")'), 'aa');
  assert.equal(value('trim_suffix("aaa", "a")'), 'aa');
  assert.equal(value('trim_prefix("foo", "foo")'), '');
  assert.equal(value('trim_suffix("foo", "foo")'), '');
  assert.equal(value('trim_prefix("foo", "")'), 'foo');
  assert.equal(value('trim_suffix("foo", "")'), 'foo');
  assert.equal(value('trim_prefix("", "x")'), '');
  assert.equal(value('trim_suffix("foo", "foobar")'), 'foo');
});

test('trim_space removes Go unicode.IsSpace runes from both ends', () => {
  assert.equal(value('trim_space(" \\t\\n foo, bar \\n\\t\\r\\n")'), 'foo, bar');
  assert.equal(value('trim_space("foo, bar")'), 'foo, bar');
  assert.equal(value('trim_space("")'), '');
  assert.equal(value('trim_space(" \\t\\n")'), '');
  assert.equal(value('trim_space(" a b ")'), 'a b');
  const spaces = [
    0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x20, 0x85, 0xa0, 0x1680,
    0x2000, 0x2001, 0x2002, 0x2003, 0x2004, 0x2005, 0x2006, 0x2007, 0x2008, 0x2009, 0x200a,
    0x2028, 0x2029, 0x202f, 0x205f, 0x3000,
  ];
  for (const cp of spaces) {
    assert.equal(value(`trim_space("${esc(cp)}x${esc(cp)}")`), 'x', `U+${cp.toString(16)} is space`);
  }
});

test('trim_space leaves runes Go does not call space, U+FEFF and U+200B included', () => {
  const notSpaces = [
    0x00, 0x08, 0x0e, 0x1f, 0x7f, 0x84, 0x86, 0xa1, 0xad, 0x167f, 0x1681, 0x180e,
    0x200b, 0x202a, 0x2030, 0x205e, 0x2060, 0x3001, 0xfeff,
  ];
  for (const cp of notSpaces) {
    const ch = String.fromCodePoint(cp);
    assert.equal(value(`trim_space("${esc(cp)}x${esc(cp)}")`), `${ch}x${ch}`, `U+${cp.toString(16)} is not space`);
  }
});

test('a lone surrogate counts as U+FFFD for the cutset, and stands when untrimmed', () => {
  assert.equal(value('trim("\\ud800x\\udc00", "\\ufffd")'), 'x');
  assert.equal(value('trim("\\ufffdx\\ufffd", "\\ud800")'), 'x');
  // Untrimmed, it is still there; the result text writes it as U+FFFD.
  assert.equal(value('trim("\\ud800x", "y")'), '\ufffdx');
  assert.equal(value('trim_space(" \\ud800x ")'), '\ufffdx');
});

test('operand type errors, in OPA words, strict and not', () => {
  const strict = (query, input) => () => rego({ query, input, strict: true });
  const cases = [
    ['x := trim(input.a, "!")', '{"a":1}', 'trim: operand 1 must be string but got number'],
    ['x := trim("!a!", input.a)', '{"a":null}', 'trim: operand 2 must be string but got null'],
    ['x := trim_left(input.a, "!")', '{"a":true}', 'trim_left: operand 1 must be string but got boolean'],
    ['x := trim_right("a", input.a)', '{"a":[]}', 'trim_right: operand 2 must be string but got array'],
    ['x := trim_prefix(input.a, "!")', '{"a":{}}', 'trim_prefix: operand 1 must be string but got object'],
    ['x := trim_suffix("a", input.a)', '{"a":1}', 'trim_suffix: operand 2 must be string but got number'],
    ['x := trim_space(input.a)', '{"a":[" "]}', 'trim_space: operand 1 must be string but got array'],
  ];
  for (const [query, input, message] of cases) {
    assert.throws(strict(query, input), (e) => e.code === 'eval_type_error' && e.message === message, message);
    assert.deepEqual(JSON.parse(rego({ query, input })), [], message);
  }
});
