// L002-lexer: The lexer: every token of Rego v1, strings and raw strings with their escapes, numbers, comments kept
// aside, the newline flag. Its row is in DESIGN.md "Leaves".
//
// tokenize(text) -> {tokens, comments}. A token is {type, value, text, start, end, line, col, nl}: `nl` is true when
// a newline comes between it and the token before it (OPA's scanner marks a newline skipped while reaching a token).
// `comments` keeps each comment as {text, line, col}, the text after the `#`. A text OPA cannot scan is a
// rego_parse_error. A character no rule takes is looked up in the registry's `lexeme` table (`$` is L036's template
// strings); with no entry it is a rego_parse_error.

import { CODES, regoError } from '../core/errors.js';
import { RegoNumber } from '../core/number.js';
import { lexemeOf } from '../core/registry.js';
import { KEYWORDS, PUNCTUATION } from '../core/syntax.js';

function fail(message) {
  throw regoError(CODES.parse, message);
}

const KEYWORD_SET = new Set(KEYWORDS);
const NUMBER_RE = /^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/;
const NUMBER_DOT_RE = /^\.[0-9]+(?:[eE][+-]?[0-9]+)?/;
const IDENT_RE = /^[A-Za-z_][A-Za-z0-9_]*/;
const ESCAPES = { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' };

class Scanner {
  constructor(text) {
    this.text = text;
    this.i = 0;
    this.line = 1;
    this.col = 1;
    this.tokens = [];
    this.comments = [];
    this.sawNewline = false;
  }

  pos() {
    return { line: this.line, col: this.col };
  }

  advance(n = 1) {
    for (let k = 0; k < n; k += 1) {
      if (this.text[this.i] === '\n') {
        this.line += 1;
        this.col = 1;
      } else {
        this.col += 1;
      }
      this.i += 1;
    }
  }

  push(type, value, start, end, startPos) {
    this.tokens.push({
      type,
      value,
      text: this.text.slice(start, end),
      start,
      end,
      line: startPos.line,
      col: startPos.col,
      nl: this.sawNewline,
    });
    this.sawNewline = false;
  }

  skipWhitespaceAndComments() {
    for (;;) {
      const ch = this.text[this.i];
      if (ch === ' ' || ch === '\t' || ch === '\r') {
        this.advance();
        continue;
      }
      if (ch === '\n') {
        this.sawNewline = true;
        this.advance();
        continue;
      }
      if (ch === '#') {
        const start = this.i;
        const { line, col } = this.pos();
        while (this.i < this.text.length && this.text[this.i] !== '\n') this.advance();
        this.comments.push({ text: this.text.slice(start + 1, this.i), line, col });
        continue;
      }
      return;
    }
  }

  number() {
    const start = this.i;
    const startPos = this.pos();
    const m = NUMBER_RE.exec(this.text.slice(this.i));
    if (m !== null) {
      this.advance(m[0].length);
      // A digit, an exponent mark, or (after a bare `0`) a hex mark right after a number makes it malformed
      // (`01`, `00`, `0x10`, `1e`, `1e+`): OPA's parseNumber rejects them, so the lexer does too.
      const next = this.text[this.i];
      if (
        (next !== undefined && next >= '0' && next <= '9') ||
        next === 'e' ||
        next === 'E' ||
        (m[0] === '0' && (next === 'x' || next === 'X'))
      ) {
        fail('a number');
      }
      this.push('number', new RegoNumber(m[0]), start, this.i, startPos);
      return;
    }
    const d = NUMBER_DOT_RE.exec(this.text.slice(this.i));
    if (d !== null) {
      // `.5` is a number of OPA's (its JSON form cannot be written, so no case shows it): read it as `0.5`.
      this.advance(d[0].length);
      const next = this.text[this.i];
      if ((next !== undefined && next >= '0' && next <= '9') || next === 'e' || next === 'E') fail('a number');
      this.push('number', new RegoNumber(`0${d[0]}`), start, this.i, startPos);
      return;
    }
    fail('a number');
  }

  string() {
    const start = this.i;
    const startPos = this.pos();
    this.advance();
    let out = '';
    let chunk = this.i;
    for (;;) {
      const c = this.text[this.i];
      if (c === undefined) fail('an unterminated string');
      if (c === '"') break;
      if (c < ' ') fail('a control character in a string');
      if (c !== '\\') {
        this.advance();
        continue;
      }
      out += this.text.slice(chunk, this.i);
      this.advance();
      const e = this.text[this.i];
      if (ESCAPES[e] !== undefined) {
        out += ESCAPES[e];
        this.advance();
      } else if (e === 'u') {
        this.advance();
        const digits = this.text.slice(this.i, this.i + 4);
        if (!/^[0-9a-fA-F]{4}$/.test(digits)) fail('four hex digits in a string escape');
        out += String.fromCharCode(parseInt(digits, 16));
        this.advance(4);
      } else {
        fail('a bad escape in a string');
      }
      chunk = this.i;
    }
    out += this.text.slice(chunk, this.i);
    this.advance();
    this.push('string', out.toWellFormed(), start, this.i, startPos);
  }

  rawString() {
    const start = this.i;
    const startPos = this.pos();
    this.advance();
    const end = this.text.indexOf('`', this.i);
    if (end === -1) fail('an unterminated raw string');
    const value = this.text.slice(this.i, end);
    this.advance(end - this.i + 1);
    this.push('string', value, start, this.i, startPos);
  }

  ident() {
    const start = this.i;
    const startPos = this.pos();
    const m = IDENT_RE.exec(this.text.slice(this.i));
    this.advance(m[0].length);
    const name = m[0];
    if (KEYWORD_SET.has(name)) this.push('keyword', name, start, this.i, startPos);
    else this.push('ident', name, start, this.i, startPos);
  }

  punct() {
    const start = this.i;
    const startPos = this.pos();
    for (const p of PUNCTUATION) {
      if (this.text.startsWith(p, this.i)) {
        this.advance(p.length);
        this.push('punct', p, start, this.i, startPos);
        return;
      }
    }
    fail(`an unexpected character ${JSON.stringify(this.text[this.i])}`);
  }

  run() {
    for (;;) {
      this.skipWhitespaceAndComments();
      const start = this.i;
      const startPos = this.pos();
      const ch = this.text[this.i];
      if (ch === undefined) {
        this.push('eof', null, start, start, startPos);
        return { tokens: this.tokens, comments: this.comments };
      }
      if (ch >= '0' && ch <= '9') {
        this.number();
        continue;
      }
      if (ch === '.' && this.text[this.i + 1] >= '0' && this.text[this.i + 1] <= '9') {
        this.number();
        continue;
      }
      if (ch === '"') {
        this.string();
        continue;
      }
      if (ch === '`') {
        this.rawString();
        continue;
      }
      if ((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_') {
        this.ident();
        continue;
      }
      const lex = lexemeOf(ch);
      if (lex !== undefined) {
        // A lexeme of the registry's table (L036's `$`): it reads its own token, or throws.
        lex(this);
        continue;
      }
      this.punct();
    }
  }
}

// tokenize(text): the tokens of `text`, ending with one `eof` token, and its comments: {tokens, comments}; a text
// OPA cannot scan is a rego_parse_error.
export function tokenize(text) {
  if (typeof text !== 'string') fail('a string to tokenize');
  return new Scanner(text).run();
}
