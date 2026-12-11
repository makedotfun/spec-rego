// L002-lexer: the lexer (DESIGN.md "Tokens"). tokenize(text) returns {tokens, comments}: every token of
// Rego v1, strings and raw strings with their escapes, numbers, comments kept aside, the newline flag.
// A token is {type, value, text, start, end, line, col, nl}, nl true when a newline comes between it and the
// token before it. A character no rule below takes is looked up in the registry's `lexeme` table ($ is
// L036-interpolation's template strings); with no entry it is a rego_parse_error. The scanner object handed to
// a lexeme is {text, pos, line, col, peek(), next(), eof()}: pos the index of the next character, peek() the
// next character ('' at the end), next() one code point consumed, eof() whether the text is spent.

import { CODES, regoError } from '../core/errors.js';
import { RegoNumber } from '../core/number.js';
import { lexemeOf } from '../core/registry.js';
import { KEYWORDS, PUNCTUATION } from '../core/syntax.js';

const KEYWORD_SET = new Set(KEYWORDS);

/** A scanner over `text` for the lexeme table: one code point at a time, with line and column. */
class Scanner {
  constructor(text, pos, line, col) {
    this.text = text;
    this.pos = pos;
    this.line = line;
    this.col = col;
  }

  eof() {
    return this.pos >= this.text.length;
  }

  peek() {
    return this.eof() ? '' : this.text[this.pos];
  }

  next() {
    if (this.eof()) return '';
    const ch = String.fromCodePoint(this.text.codePointAt(this.pos));
    this.pos += ch.length;
    if (ch === '\n') {
      this.line += 1;
      this.col = 1;
    } else {
      this.col += 1;
    }
    return ch;
  }
}

function parseFail(message) {
  throw regoError(CODES.parse, message);
}

const IDENT_START = /[A-Za-z_]/;
const IDENT_PART = /[A-Za-z0-9_]/;
const DIGIT = /[0-9]/;
const HEX = /[0-9A-Fa-f]/;
const NUMBER_RE = /^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/;
const STRING_ESCAPES = { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' };

/** The lexer state: the source, the tokens and comments so far, and where the next token starts. */
class Lexer {
  constructor(text) {
    this.text = text;
    this.i = 0;
    this.line = 1;
    this.col = 1;
    this.tokens = [];
    this.comments = [];
    this.sawNewline = false;
  }

  /** The code point at `i`, or '' past the end. */
  at(i) {
    return i >= this.text.length ? '' : String.fromCodePoint(this.text.codePointAt(i));
  }

  /** Consume one code point, tracking line and column. */
  step() {
    const ch = this.at(this.i);
    this.i += ch.length;
    if (ch === '\n') {
      this.line += 1;
      this.col = 1;
      this.sawNewline = true;
    } else {
      this.col += 1;
    }
    return ch;
  }

  /** Skip whitespace and comments; a newline anywhere in them marks the next token's `nl`. */
  skipSpace() {
    for (;;) {
      const ch = this.at(this.i);
      if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
        this.step();
        continue;
      }
      if (ch === '#') {
        const start = this.i;
        const line = this.line;
        const col = this.col;
        while (this.i < this.text.length && this.at(this.i) !== '\n') this.step();
        this.comments.push({ text: this.text.slice(start, this.i), line, col });
        continue;
      }
      return;
    }
  }

  /** A token starting here, with the newline flag the skipped text left. */
  token(type, value, text, start, end, line, col) {
    const tok = { type, value, text, start, end, line, col, nl: this.sawNewline };
    this.sawNewline = false;
    this.tokens.push(tok);
    return tok;
  }

  lexNumber(start, line, col) {
    const rest = this.text.slice(start);
    const m = NUMBER_RE.exec(rest);
    const text = m[0];
    for (let k = 0; k < text.length; k++) this.step();
    const next = this.at(this.i);
    if (/[A-Za-z_]/.test(next)) parseFail('illegal number format');
    return this.token('number', new RegoNumber(text), text, start, this.i, line, col);
  }

  lexIdent(start, line, col) {
    while (IDENT_PART.test(this.at(this.i))) this.step();
    const text = this.text.slice(start, this.i);
    if (KEYWORD_SET.has(text)) return this.token('keyword', text, text, start, this.i, line, col);
    return this.token('ident', text, text, start, this.i, line, col);
  }

  lexEscape() {
    const ch = this.step();
    if (STRING_ESCAPES[ch] !== undefined) return STRING_ESCAPES[ch];
    if (ch !== 'u') parseFail('illegal escape sequence');
    let code = 0;
    for (let k = 0; k < 4; k++) {
      const d = this.at(this.i);
      if (!HEX.test(d)) parseFail('illegal unicode escape');
      code = code * 16 + parseInt(d, 16);
      this.step();
    }
    if (code >= 0xd800 && code <= 0xdbff && this.text[this.i] === '\\' && this.text[this.i + 1] === 'u') {
      let low = 0;
      let ok = true;
      for (let k = 0; k < 4; k++) {
        const d = this.text[this.i + 2 + k];
        if (d === undefined || !HEX.test(d)) {
          ok = false;
          break;
        }
        low = low * 16 + parseInt(d, 16);
      }
      if (ok && low >= 0xdc00 && low <= 0xdfff) {
        this.i += 6;
        this.col += 6;
        return String.fromCodePoint(0x10000 + ((code - 0xd800) << 10) + (low - 0xdc00));
      }
    }
    return String.fromCharCode(code);
  }

  lexString(start, line, col) {
    this.step();
    let out = '';
    let piece = this.i;
    for (;;) {
      const ch = this.at(this.i);
      if (ch === '') parseFail('unterminated string');
      if (ch === '"') break;
      if (ch < ' ') parseFail('illegal character in string');
      if (ch !== '\\') {
        this.step();
        continue;
      }
      out += this.text.slice(piece, this.i);
      this.step();
      out += this.lexEscape();
      piece = this.i;
    }
    out += this.text.slice(piece, this.i);
    this.step();
    const text = this.text.slice(start, this.i);
    return this.token('string', out.toWellFormed(), text, start, this.i, line, col);
  }

  lexRawString(start, line, col) {
    this.step();
    while (this.at(this.i) !== '`') {
      if (this.i >= this.text.length) parseFail('unterminated string');
      this.step();
    }
    this.step();
    const text = this.text.slice(start, this.i);
    return this.token('string', text.slice(1, -1), text, start, this.i, line, col);
  }

  lexPunct(start, line, col) {
    for (const p of PUNCTUATION) {
      if (this.text.startsWith(p, start)) {
        for (let k = 0; k < p.length; k++) this.step();
        return this.token('punct', p, p, start, this.i, line, col);
      }
    }
    return null;
  }

  lexOther() {
    const ch = this.at(this.i);
    const lex = lexemeOf(ch);
    if (lex === undefined) parseFail(`illegal character '${ch}'`);
    const scanner = new Scanner(this.text, this.i, this.line, this.col);
    const tok = lex(scanner);
    this.i = scanner.pos;
    this.line = scanner.line;
    this.col = scanner.col;
    tok.nl = this.sawNewline;
    this.sawNewline = false;
    this.tokens.push(tok);
    return tok;
  }

  run() {
    for (;;) {
      this.skipSpace();
      const start = this.i;
      const line = this.line;
      const col = this.col;
      const ch = this.at(this.i);
      if (ch === '') break;
      if (DIGIT.test(ch)) this.lexNumber(start, line, col);
      else if (IDENT_START.test(ch)) this.lexIdent(start, line, col);
      else if (ch === '"') this.lexString(start, line, col);
      else if (ch === '`') this.lexRawString(start, line, col);
      else if (this.lexPunct(start, line, col) === null) this.lexOther();
    }
    this.tokens.push({ type: 'eof', value: null, text: '', start: this.i, end: this.i, line: this.line, col: this.col, nl: this.sawNewline });
    return { tokens: this.tokens, comments: this.comments };
  }
}

/** tokenize(text): the tokens of `text`, ending with one `eof` token, and its comments. */
export function tokenize(text) {
  return new Lexer(text).run();
}
