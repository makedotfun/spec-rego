// The lexer's scanner and its character readers (L002-lexer). A Scanner holds the
// source and the position; tokenize() drives it. A lexeme (a later leaf's, e.g.
// L036's `$`) receives the Scanner and reads its own token from it.
//
// Positions are 1-based lines and columns. A CR, an LF or a CRLF is one newline.
// `sawNewline` is set only by skipSpace, for the newline flag of the next token:
// a newline inside a token (a raw string, a comment) is that token's own.

import { CODES, regoError } from '../core/errors.js';
import { KEYWORDS, PUNCTUATION } from '../core/syntax.js';
import { num } from '../core/number.js';

const isDigit = (ch) => ch >= '0' && ch <= '9';
const isWord = (ch) => (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_';
const isWordChar = (ch) => isWord(ch) || isDigit(ch);

export class Scanner {
  constructor(text) {
    this.text = text;
    this.i = 0;
    this.line = 1;
    this.col = 1;
    this.tokens = [];
    this.comments = [];
    this.sawNewline = false;
  }

  /** The character at the position, or '' past the end. */
  ch(at = this.i) {
    return at < this.text.length ? this.text[at] : '';
  }

  /** Past one character, keeping line and column (a CR, LF or CRLF is one newline). */
  bump() {
    const ch = this.text[this.i];
    this.i += 1;
    if (ch === '\r') {
      if (this.text[this.i] === '\n') this.i += 1;
      this.line += 1;
      this.col = 1;
    } else if (ch === '\n') {
      this.line += 1;
      this.col = 1;
    } else {
      this.col += 1;
    }
    return ch;
  }

  /** A parse error at the current position. */
  fail(message) {
    throw regoError(CODES.parse, message);
  }

  /** The source text from `start` to the current position. */
  slice(start) {
    return this.text.slice(start, this.i);
  }

  /** A token of `type` and `value`, from `start` to here, at `line` and `col`. */
  emit(type, value, start, line, col) {
    const token = { type, value, text: this.slice(start), start, end: this.i, line, col, nl: this.sawNewline };
    this.tokens.push(token);
    this.sawNewline = false;
    return token;
  }

  /** Whitespace and comments up to the next token, noting a newline between tokens. */
  skipSpace() {
    for (;;) {
      const ch = this.ch();
      if (ch === ' ' || ch === '\t') {
        this.bump();
        continue;
      }
      if (ch === '\r' || ch === '\n') {
        this.sawNewline = true;
        this.bump();
        continue;
      }
      if (ch === '#') {
        this.readComment();
        continue;
      }
      return;
    }
  }

  /** A comment from `#` to the end of the line, kept aside, the newline left. */
  readComment() {
    const line = this.line;
    const col = this.col;
    const start = this.i;
    while (this.i < this.text.length) {
      const ch = this.ch();
      if (ch === '\r' || ch === '\n') break;
      this.bump();
    }
    this.comments.push({ text: this.slice(start), line, col });
  }
}

/** A number: `0`, a non-zero run of digits, an optional fraction and exponent. */
export function readNumber(s) {
  const start = s.i;
  const line = s.line;
  const col = s.col;
  if (s.ch() === '0' && isDigit(s.ch(s.i + 1))) s.fail('a number must not start with 0');
  while (isDigit(s.ch())) s.bump();
  if (s.ch() === '.' && isDigit(s.ch(s.i + 1))) {
    s.bump();
    while (isDigit(s.ch())) s.bump();
  }
  if (s.ch() === 'e' || s.ch() === 'E') {
    let j = s.i + 1;
    if (s.ch(j) === '+' || s.ch(j) === '-') j += 1;
    if (!isDigit(s.ch(j))) s.fail('a number needs digits after its exponent');
    s.bump();
    if (s.ch() === '+' || s.ch() === '-') s.bump();
    while (isDigit(s.ch())) s.bump();
  }
  if (s.ch() === '.') s.fail('a number must not be followed by .');
  return s.emit('number', num(s.slice(start)), start, line, col);
}

const STRING_ESCAPES = { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' };

/** A quoted string, escapes decoded, a lone surrogate read as U+FFFD. */
export function readString(s) {
  const start = s.i;
  const line = s.line;
  const col = s.col;
  s.bump();
  let out = '';
  let piece = s.i;
  for (;;) {
    const ch = s.ch();
    if (ch === '') s.fail('an unterminated string');
    if (ch === '"') break;
    if (ch === '\r' || ch === '\n') s.fail('a string must not hold a newline');
    if (ch < ' ' && ch !== '\t') s.fail('a string must not hold a control character');
    if (ch !== '\\') {
      s.bump();
      continue;
    }
    out += s.text.slice(piece, s.i);
    s.bump();
    const e = s.ch();
    if (e === 'u') {
      const hex = s.text.slice(s.i + 1, s.i + 5);
      if (!/^[0-9a-fA-F]{4}$/.test(hex)) s.fail('a string needs four hex digits after \\u');
      out += String.fromCharCode(parseInt(hex, 16));
      s.i += 5;
      s.col += 5;
    } else if (STRING_ESCAPES[e] !== undefined) {
      out += STRING_ESCAPES[e];
      s.bump();
    } else {
      s.fail('a bad escape in a string');
    }
    piece = s.i;
  }
  out += s.text.slice(piece, s.i);
  s.bump();
  return s.emit('string', out.toWellFormed(), start, line, col);
}

/** A raw string: backticks, no escapes, newlines allowed. */
export function readRawString(s) {
  const start = s.i;
  const line = s.line;
  const col = s.col;
  s.bump();
  const open = s.i;
  for (;;) {
    const ch = s.ch();
    if (ch === '') s.fail('an unterminated raw string');
    if (ch === '`') break;
    s.bump();
  }
  const value = s.text.slice(open, s.i);
  s.bump();
  return s.emit('string', value, start, line, col);
}

/** A word: a keyword, or an identifier. `and` and `or` are identifiers here. */
export function readWord(s) {
  const start = s.i;
  const line = s.line;
  const col = s.col;
  while (isWordChar(s.ch())) s.bump();
  const word = s.slice(start);
  return s.emit(KEYWORDS.includes(word) ? 'keyword' : 'ident', word, start, line, col);
}

/** Punctuation, longest first, or null when no punctuation starts here. */
export function readPunct(s) {
  const start = s.i;
  const line = s.line;
  const col = s.col;
  for (const p of PUNCTUATION) {
    if (s.text.startsWith(p, s.i)) {
      for (let k = 0; k < p.length; k++) s.bump();
      return s.emit('punct', p, start, line, col);
    }
  }
  return null;
}

/** Whether `ch` starts a token the lexer reads itself. */
export function startsToken(ch) {
  return isDigit(ch) || isWord(ch) || ch === '"' || ch === '`' || PUNCTUATION.some((p) => p.startsWith(ch));
}
