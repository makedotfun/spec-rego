// L003-parser: The parser core: modules (package, imports, every rule head form, `default`, `else` chains), bodies
// and their separators, terms and the operator precedence, refs, calls, `=` and `:=`, `with`, keywords as ref
// segments, parse errors. Its row is in DESIGN.md "Leaves".

import { tokenize } from '../lexer/lexer.js';
import { CODES, regoError } from '../core/errors.js';
import { tokenKey } from '../core/syntax.js';
import { parseTerm, parseRef, callOf } from './terms.js';
import { moduleOf } from './rules.js';

export class Parser {
  constructor(source) {
    this.source = source;
    Object.assign(this, tokenize(source));
    this.i = 0; this.wild = 0;
  }
  peek(n = 0) { return this.tokens[Math.min(this.i + n, this.tokens.length - 1)]; }
  next() { return this.tokens[this.i++]; }
  at(key) { return tokenKey(this.peek()) === key; }
  accept(key) { return this.at(key) ? this.next() : null; }
  expect(key) { return this.accept(key) ?? this.fail(`expected ${key}`); }
  fail(message) { throw regoError(CODES.parse, message); }
  text(from) { return this.source.slice(from.start, this.tokens[this.i - 1]?.end ?? from.start); }
  mark() { return this.i; }
  reset(mark) { this.i = mark; }
  parseTerm(power = 0) { return parseTerm(this, power); }
  parseRef(head) { return parseRef(this, head); }
  membership(left) {
    if (!this.at(',')) return left;
    const mark = this.mark();
    this.next();
    const right = this.parseTerm(10);
    if (this.accept('in')) return callOf('internal.member_3', [left, right, this.parseTerm(10)], 'in');
    this.reset(mark);
    return left;
  }
  parseBody(close) {
    const body = [];
    while (!this.at(close)) {
      if (this.at('eof')) this.fail(`expected ${close}`);
      body.push(this.parseLiteral());
      if (this.accept(';') && this.at(close)) this.fail('trailing semicolon');
    }
    this.expect(close);
    return body;
  }
  parseLiteral() {
    const start = this.peek(), negated = !!this.accept('not');
    let node;
    if (this.at('some') || this.at('every')) node = this.declaration();
    else {
      let term = this.membership(this.parseTerm());
      if (this.at('=') || this.at(':=')) {
        const op = this.next().value;
        term = callOf(op === '=' ? 'eq' : 'assign', [term, this.parseTerm()], op);
      }
      node = { kind: 'Expr', term };
    }
    node.negated = negated; node.with = [];
    while (this.accept('with')) {
      const target = this.parseTerm(); this.expect('as');
      node.with.push({ target, value: this.parseTerm() });
    }
    node.text = this.text(start);
    if ((this.logic ?? []).includes(this.peek().value)) {
      const word = this.next().value;
      return { kind: word === 'and' ? 'And' : 'Or', left: [node], right: [this.parseLiteral()],
        text: this.text(start), negated: false, with: [] };
    }
    return node;
  }
  declaration() {
    const word = this.next().value, vars = [this.parseTerm(10)];
    while (this.accept(',')) vars.push(this.parseTerm(10));
    if (!this.accept('in')) return { kind: 'Some', vars };
    const domain = this.parseTerm(), key = vars.length > 1 ? vars[0] : null, value = vars.at(-1);
    if (word === 'every') { this.expect('{'); return { kind: 'Every', key, value, domain, body: this.parseBody('}') }; }
    return { kind: 'SomeIn', key, value, domain };
  }
}

// parseModule(text, index): the Module node of the Rego source `text`, the module at `index` of `modules` (its rules
// carry it as `module`, and a located message names it module-<index>.rego); a text OPA refuses is a rego_parse_error.
export function parseModule(text, index = 0) {
  return moduleOf(new Parser(text), index);
}

// parseQuery(text): the body (an array of literals) of the query `text`.
export function parseQuery(text) {
  const p = new Parser(text);
  if (p.at('eof')) p.fail('empty query');
  return p.parseBody('eof');
}
