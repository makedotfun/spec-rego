// The lexer (L002-lexer): every token of Rego v1. tokenize(text) is {tokens,
// comments}. A token is {type, value, text, start, end, line, col, nl}: `nl`
// true when a newline comes between it and the token before it. Comments are
// kept aside as {text, line, col}. A character no reader takes is looked up in
// the registry's lexeme table (`$` is L036's template strings); with no entry
// it is a rego_parse_error. Only the code of a parse error is ever compared.

import { CODES, regoError } from '../core/errors.js';
import { lexemeOf } from '../core/registry.js';
import { Scanner, readNumber, readPunct, readRawString, readString, readWord } from './scan.js';

const isDigit = (ch) => ch >= '0' && ch <= '9';
const isWord = (ch) => (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_';
const PUNCT_START = new Set([':', '=', '!', '<', '>', '+', '-', '*', '/', '%', '&', '|', '{', '}', '[', ']', '(', ')', '.', ',', ';']);

/** The {tokens, comments} of the Rego source `text`. */
export function tokenize(text) {
  if (typeof text !== 'string') throw regoError(CODES.parse, 'a module is text');
  const s = new Scanner(text);
  for (;;) {
    s.skipSpace();
    const line = s.line;
    const col = s.col;
    const start = s.i;
    const ch = s.ch();
    if (ch === '') {
      s.emit('eof', null, start, line, col);
      return { tokens: s.tokens, comments: s.comments };
    }
    if (isDigit(ch)) {
      readNumber(s);
      continue;
    }
    if (ch === '"') {
      readString(s);
      continue;
    }
    if (ch === '`') {
      readRawString(s);
      continue;
    }
    if (isWord(ch)) {
      readWord(s);
      continue;
    }
    if (PUNCT_START.has(ch)) {
      if (readPunct(s) !== null) continue;
    }
    const lex = lexemeOf(ch);
    if (lex === undefined) s.fail(`unexpected character ${JSON.stringify(ch)}`);
    const token = lex(s);
    if (token !== undefined && s.tokens[s.tokens.length - 1] !== token) s.tokens.push(token);
  }
}
