// The parser core (L003-parser): the parser object `p` every parse function
// is handed, and the two entry points. `p` reads the tokens of one module or
// query: peek, next, at, accept, expect, fail, parseTerm, parseLiteral,
// parseBody, parseRef, text (the source text from a token to the last one
// consumed), mark and reset. `p.module` is the Module being parsed, or null
// for a query (a query enables no `and`/`or`).

import { CODES, regoError } from '../core/errors.js';
import { tokenKey } from '../core/syntax.js';
import { tokenize } from '../lexer/lexer.js';
import { parseBody, parseLiteral } from './bodies.js';
import { parseRef } from './ref.js';
import { parseModule as moduleOf, parseRule } from './rules.js';
import { parseTerm } from './terms.js';

class Parser {
  constructor(tokens, comments, source) {
    this.tokens = tokens;
    this.comments = comments;
    this.source = source;
    this.pos = 0;
    this.module = null;
  }

  /** The token `n` ahead, without consuming it (the `eof` token past the end). */
  peek(n = 0) {
    return this.tokens[Math.min(this.pos + n, this.tokens.length - 1)];
  }

  /** Consumes and returns the current token. */
  next() {
    const token = this.tokens[this.pos];
    if (this.pos < this.tokens.length - 1) this.pos += 1;
    return token;
  }

  /** The last consumed token, or null. */
  last() {
    return this.pos > 0 ? this.tokens[this.pos - 1] : null;
  }

  /** Whether the current token's key is `key`. */
  at(key) {
    return tokenKey(this.peek()) === key;
  }

  /** Consumes and returns the token if `p.at(key)`, else null. */
  accept(key) {
    if (!this.at(key)) return null;
    return this.next();
  }

  /** Consumes and returns the token, else throws a `rego_parse_error`. */
  expect(key) {
    if (!this.at(key)) return this.fail(`expected ${key}`);
    return this.next();
  }

  /** Throws a `rego_parse_error`. */
  fail(message) {
    throw regoError(CODES.parse, message);
  }

  /** A term whose operators bind tighter than `minPower`. */
  parseTerm(minPower = 0) {
    return parseTerm(this, minPower);
  }

  /** One body literal, modifiers included. */
  parseLiteral() {
    return parseLiteral(this);
  }

  /** Literals up to the token `close` (consumed). */
  parseBody(close) {
    return parseBody(this, close);
  }

  /** The ref suffixes after the term `head`. */
  parseRef(head) {
    return parseRef(this, head);
  }

  /** The source text from `fromToken` to the last consumed token. */
  text(fromToken) {
    const last = this.last();
    if (last === null) return '';
    return this.source.slice(fromToken.start, last.end);
  }

  /** The current place. */
  mark() {
    return this.pos;
  }

  /** A return to `mark`'s place. */
  reset(mark) {
    this.pos = mark;
  }
}

/** parseModule(text, index): the Module node of the Rego source `text`, the
 *  module at `index` of `modules`. */
export function parseModule(text, index) {
  const { tokens, comments } = tokenize(text);
  const p = new Parser(tokens, comments, text);
  return moduleOf(p, text, index);
}

/** parseQuery(text): the body (an array of literals) of the query `text`. */
export function parseQuery(text) {
  const { tokens, comments } = tokenize(text);
  const p = new Parser(tokens, comments, text);
  return parseBody(p, 'eof');
}

export { parseRule };
