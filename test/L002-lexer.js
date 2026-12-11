// L002-lexer: tokenize, the token stream of a source text. A token is {type, value, text, start, end, line, col,
// nl}; `nl` is true when a newline is skipped reaching it. Comments are kept aside in `comments`.

import { strict as assert } from 'node:assert';
import { tokenize } from '../src/lexer/lexer.js';

// Keywords, idents, and the `eof` token (value null, last).
{
  const { tokens } = tokenize('package test');
  assert.equal(tokens.length, 3);
  assert.equal(tokens[0].type, 'keyword');
  assert.equal(tokens[0].value, 'package');
  assert.equal(tokens[1].type, 'ident');
  assert.equal(tokens[1].value, 'test');
  assert.equal(tokens[2].type, 'eof');
  assert.equal(tokens[2].value, null);
}

// Punctuation is longest first: `:=` is one token, `==` one, `!=` one, `<=` one.
{
  const { tokens } = tokenize('a := b == c != d <= e');
  const values = tokens.filter((t) => t.type === 'punct').map((t) => t.value);
  assert.deepEqual(values, [':=', '==', '!=', '<=']);
}

// Numbers: integers, fractions, exponents, a leading `-` belonging to the `-` token, `.5` read as `0.5`.
{
  const { tokens } = tokenize('1 1.5 1e3 1.5E-2 30 -0 .5');
  const nums = tokens.filter((t) => t.type === 'number').map((t) => t.text);
  assert.deepEqual(nums, ['1', '1.5', '1e3', '1.5E-2', '30', '0', '.5']);
  assert.equal(tokens.filter((t) => t.type === 'number')[6].value.text, '0.5');
  assert.equal(tokens.filter((t) => t.type === 'number')[5].value.text, '0');
  assert.deepEqual(tokens.filter((t) => t.type === 'punct').map((t) => t.value), ['-']);
}

// A malformed number is a parse error: a leading zero, a hex mark, an unfinished exponent.
assert.throws(() => tokenize('01'), (e) => e.errors[0].code === 'rego_parse_error');
assert.throws(() => tokenize('00'), (e) => e.errors[0].code === 'rego_parse_error');
assert.throws(() => tokenize('0x10'), (e) => e.errors[0].code === 'rego_parse_error');
assert.throws(() => tokenize('1e'), (e) => e.errors[0].code === 'rego_parse_error');
assert.throws(() => tokenize('1e+'), (e) => e.errors[0].code === 'rego_parse_error');

// Strings: escapes, `\uXXXX`, a lone surrogate becoming U+FFFD, raw strings keeping backslashes and newlines.
{
  const { tokens } = tokenize('"a\\nb\\t\\"c\\\\d/e\\u0041"');
  assert.equal(tokens[0].type, 'string');
  assert.equal(tokens[0].value, 'a\nb\t"c\\d/eA');
  const { tokens: raw } = tokenize('`a\\nb`');
  assert.equal(raw[0].value, 'a\\nb');
  const { tokens: sur } = tokenize('"\\ud800"');
  assert.equal(sur[0].value, '\uFFFD');
  const { tokens: pair } = tokenize('"\\ud83d\\ude00"');
  assert.equal(pair[0].value, '\u{1F600}');
}
assert.throws(() => tokenize('"a\\q"'), (e) => e.errors[0].code === 'rego_parse_error');
assert.throws(() => tokenize('"abc'), (e) => e.errors[0].code === 'rego_parse_error');
assert.throws(() => tokenize("'a'"), (e) => e.errors[0].code === 'rego_parse_error');
assert.throws(() => tokenize('@foo'), (e) => e.errors[0].code === 'rego_parse_error');

// Comments run `#` to the end of the line and are kept aside with their text, line and column.
{
  const { tokens, comments } = tokenize('input.a # trailing\n# whole line\ninput.b');
  assert.equal(comments.length, 2);
  assert.equal(comments[0].text, ' trailing');
  assert.equal(comments[0].line, 1);
  assert.equal(comments[1].text, ' whole line');
  assert.equal(comments[1].line, 2);
  assert.equal(tokens.filter((t) => t.type === 'ident').length, 4);
}

// `nl` is set when a `\n` is skipped reaching a token, and not for a space or a lone `\r`.
{
  const { tokens } = tokenize('a b\nc\rd');
  const idents = tokens.filter((t) => t.type === 'ident');
  assert.equal(idents[0].nl, false);
  assert.equal(idents[1].nl, false);
  assert.equal(idents[2].nl, true);
  assert.equal(idents[3].nl, false);
}

// Positions: start/end offsets, line and column (1-based).
{
  const { tokens } = tokenize('a\n  b');
  assert.equal(tokens[0].start, 0);
  assert.equal(tokens[0].end, 1);
  assert.equal(tokens[0].line, 1);
  assert.equal(tokens[0].col, 1);
  assert.equal(tokens[1].start, 4);
  assert.equal(tokens[1].line, 2);
  assert.equal(tokens[1].col, 3);
}
