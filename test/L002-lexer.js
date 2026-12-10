import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { tokenize } from '../src/lexer/lexer.js';

test('tokens preserve numbers, positions, comments and newlines', () => {
  const { tokens, comments } = tokenize('1.0 # hello\ninput.if := `x`');
  assert.equal(tokens[0].value.text, '1.0');
  assert.equal(tokens[1].nl, true);
  assert.equal(tokens[3].type, 'keyword');
  assert.equal(comments[0].text, '# hello');
  assert.equal(tokens.at(-1).type, 'eof');
});
test('strings and invalid lexemes', () => {
  assert.equal(tokenize('"a\\n\\u0041"').tokens[0].value, 'a\nA');
  for (const source of ['01', '"x', '@', '"\\q"']) {
    assert.throws(() => tokenize(source), { code: 'rego_parse_error' });
  }
});
