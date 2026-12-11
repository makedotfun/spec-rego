// L003-parser: The parser core: modules (package, imports, every rule head form, `default`, `else` chains), bodies
// and their separators, terms and the operator precedence, refs, calls, `=` and `:=`, `with`, keywords as ref
// segments, parse errors. Its row is in DESIGN.md "Leaves". The parser is split by concern: parser.js is the
// Parser class (the `p` interface DESIGN.md "The parser" names) and the entry points; term.js parses terms, refs
// and calls; body.js parses bodies and literals; rule.js parses modules, imports and rules.

import { regoError } from '../core/errors.js';
import { tokenKey } from '../core/syntax.js';
import { tokenize } from '../lexer/lexer.js';
import { parseBody, parseLiteral, parseQueryBody } from './body.js';
import { parseModuleBody } from './rule.js';
import { parseOperand, parseRef, parseTerm } from './term.js';

/** The Parser: the token stream of one source text, and the `p` interface the registry's parse functions use. */
export class Parser {
  constructor(source) {
    const { tokens, comments } = tokenize(source);
    this.source = source;
    this.tokens = tokens;
    this.comments = comments;
    this.pos = 0;
    this.lastEnd = 0;
    this.wildcards = 0;
    this.logic = new Set();
  }

  /** The token `n` ahead (0 is the current one), clamped to the trailing `eof` token. */
  peek(n = 0) {
    return this.tokens[Math.min(this.pos + n, this.tokens.length - 1)];
  }

  /** The current token, advancing past it (never past the trailing `eof` token). */
  next() {
    const tok = this.tokens[this.pos];
    if (this.pos < this.tokens.length - 1) this.pos += 1;
    this.lastEnd = tok.end;
    return tok;
  }

  /** Whether the current token's key is `key`. */
  at(key) {
    return tokenKey(this.peek()) === key;
  }

  /** The current token when its key is `key` (consumed), else null. */
  accept(key) {
    if (!this.at(key)) return null;
    return this.next();
  }

  /** The current token when its key is `key` (consumed), else a parse error. */
  expect(key) {
    const tok = this.accept(key);
    if (tok === null) this.fail(`expected ${key}`);
    return tok;
  }

  /** A parse error at the current token: only its code is compared, so the message is OPA-shaped but free. */
  fail(message) {
    throw regoError('rego_parse_error', message);
  }

  /** The source text from `fromToken`'s start to the last consumed token's end. */
  text(fromToken) {
    return this.source.slice(fromToken.start, this.lastEnd);
  }

  /** A mark the parser can be reset to (position, wildcard count, last end). */
  mark() {
    return { pos: this.pos, wildcards: this.wildcards, lastEnd: this.lastEnd };
  }

  /** Restore a mark from mark(). */
  reset(m) {
    this.pos = m.pos;
    this.wildcards = m.wildcards;
    this.lastEnd = m.lastEnd;
  }

  /** A fresh name for one `_` wildcard (each `_` gets its own). */
  wildcard() {
    const name = `_$${this.wildcards}`;
    this.wildcards += 1;
    return name;
  }

  parseTerm(minPower, commaIn) {
    return parseTerm(this, minPower, commaIn);
  }

  parseOperand() {
    return parseOperand(this);
  }

  parseRef(head, startTok) {
    return parseRef(this, head, startTok);
  }

  parseLiteral() {
    return parseLiteral(this);
  }

  parseBody(close) {
    return parseBody(this, close);
  }
}

// parseModule(text, index): the Module node of the Rego source `text`, the module at `index` of `modules` (its rules
// carry it as `module`, and a located message names it module-<index>.rego); a text OPA refuses is a rego_parse_error.
export function parseModule(text, index) {
  const p = new Parser(text);
  return parseModuleBody(p, index);
}

// parseQuery(text): the body (an array of literals) of the query `text`.
export function parseQuery(text) {
  const p = new Parser(text);
  return parseQueryBody(p);
}
