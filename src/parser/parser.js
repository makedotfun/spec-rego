// L003-parser: the parser core (DESIGN.md "Parser", "Grammar"). parseModule(text, index) is the Module node of
// the Rego source `text`, the module at `index` of `modules` (its rules carry it as `module`); parseQuery(text)
// is the body (an array of literals) of the query `text`. The Parser object is what the syntax tables' parse
// functions receive: peek(n), next(), at(key), accept(key), expect(key), fail(message), parseTerm(minPower,
// commaIn), parseLiteral(), parseBody(close), parseRef(head), text(fromToken), mark(), reset(mark).
// parseTerm(minPower=0) parses one term with the infix precedence; commaIn says whether a `,` after it may
// start the `k, v in xs` form (the literal's first term, a parenthesised term, an =/:= right side — not a call
// argument, an array element or a ref operand). walkAst(node, visit) visits every node of an AST.

import { CODES, regoError } from '../core/errors.js';
import { tokenKey } from '../core/syntax.js';
import { tokenize } from '../lexer/lexer.js';
import { parseBody } from './body.js';
import { parseRule } from './rules.js';
import { parseLiteral } from './body.js';
import { parseOperand, parseRef, parseTerm, refOf, scalarOf } from './terms.js';

/** The Parser: the token stream and the state a parse function works on. */
export class Parser {
  constructor(text, tokens) {
    this.source = text;
    this.tokens = tokens;
    this.index = 0;
    this.inQuery = false;
    this.logic = [];
    this.moduleIndex = 0;
    this.underscore = 0;
  }

  peek(n) {
    const i = this.index + (n === undefined ? 0 : n);
    return this.tokens[Math.min(i, this.tokens.length - 1)];
  }

  prev() {
    return this.index === 0 ? null : this.tokens[this.index - 1];
  }

  next() {
    const tok = this.peek();
    if (this.index < this.tokens.length - 1) this.index += 1;
    return tok;
  }

  at(key) {
    return tokenKey(this.peek()) === key;
  }

  accept(key) {
    if (this.at(key)) {
      this.next();
      return true;
    }
    return false;
  }

  expect(key) {
    if (!this.at(key)) this.fail(`expected ${key}`);
    return this.next();
  }

  fail(message) {
    throw regoError(CODES.parse, message);
  }

  mark() {
    return this.index;
  }

  reset(mark) {
    this.index = mark;
  }

  /** The source from `from` (a token or an offset) to the end of the last token taken. */
  text(from) {
    const start = typeof from === 'number' ? from : from.start;
    const prev = this.prev();
    const end = prev === null ? 0 : prev.end;
    return this.source.slice(start, end);
  }

  textFrom(from) {
    return this.text(from);
  }

  /** The next name for a `_`: each `_` gets its own `_$<n>`. */
  freshUnderscore() {
    const name = `_$${this.underscore}`;
    this.underscore += 1;
    return name;
  }

  parseTerm(minPower, commaIn) {
    return parseTerm(this, minPower === undefined ? 0 : minPower, commaIn === undefined ? false : commaIn);
  }

  parseOperand() {
    return parseOperand(this);
  }

  parseLiteral() {
    return parseLiteral(this);
  }

  parseBody(close) {
    return parseBody(this, close);
  }

  parseRef(head) {
    return parseRef(this, head);
  }
}

/** One dotted path of idents and keywords, as its segment tokens and its source text. */
function parseDotted(p) {
  const first = p.next();
  if (first.type !== 'ident' && first.type !== 'keyword') p.fail('expected a name');
  const segments = [first];
  for (;;) {
    const dot = p.peek();
    const prev = p.prev();
    if (dot.type !== 'punct' || dot.value !== '.') break;
    if (prev === null || dot.start !== prev.end) break;
    const seg = p.peek(1);
    if (seg === undefined || seg.start !== dot.end) break;
    if (seg.type !== 'ident' && seg.type !== 'keyword') p.fail('expected a name after .');
    p.next();
    p.next();
    segments.push(seg);
  }
  return { segments, text: p.textFrom(first) };
}

/** The package ref: a Ref of data, its path the package segments. */
function parsePackageRef(p) {
  const dotted = parseDotted(p);
  return refOf(
    { kind: 'Var', text: 'data', name: 'data' },
    dotted.segments.map((tok) => scalarOf(tok.value, tok.text)),
    dotted.text,
  );
}

/** An import path: a Ref whose head is its first segment (data, input, future or rego). */
function parseImportPath(p) {
  const dotted = parseDotted(p);
  const head = dotted.segments[0];
  return refOf(
    { kind: 'Var', text: head.text, name: head.value },
    dotted.segments.slice(1).map((tok) => scalarOf(tok.value, tok.text)),
    dotted.text,
  );
}

/** The logic words an import enables: rego.v2 and future.keywords enable and and or. */
function logicWords(path) {
  const parts = [path.head.name, ...path.path.map((segment) => segment.value)];
  const dotted = parts.join('.');
  if (dotted === 'rego.v2' || dotted === 'future.keywords') return ['and', 'or'];
  if (dotted === 'future.keywords.and') return ['and'];
  if (dotted === 'future.keywords.or') return ['or'];
  return [];
}

/** parseModule(text, index): the Module node of the Rego source `text`, the module at `index`. */
export function parseModule(text, index) {
  const { tokens, comments } = tokenize(text);
  const p = new Parser(text, tokens);
  p.moduleIndex = index;
  p.expect('package');
  const packageRef = parsePackageRef(p);
  const imports = [];
  const logic = [];
  while (p.at('import')) {
    const start = p.peek();
    p.next();
    const path = parseImportPath(p);
    let alias = null;
    if (p.at('as')) {
      p.next();
      const name = p.next();
      if (name.type !== 'ident') p.fail('expected an alias name after as');
      alias = name.value;
    }
    imports.push({ kind: 'Import', text: p.textFrom(start), path, alias });
    for (const word of logicWords(path)) {
      if (!logic.includes(word)) logic.push(word);
    }
  }
  p.logic = logic;
  const rules = [];
  while (!p.at('eof')) rules.push(parseRule(p, index));
  return { kind: 'Module', text, package: packageRef, imports, rules, logic, comments };
}

/** parseQuery(text): the body (an array of literals) of the query `text`. */
export function parseQuery(text) {
  const { tokens } = tokenize(text);
  const p = new Parser(text, tokens);
  p.inQuery = true;
  if (p.at('eof')) p.fail('empty query');
  return parseBody(p, 'eof');
}

/** walkAst(node, visit): call visit on every node of the AST `node`, depth first. */
export function walkAst(node, visit) {
  if (node === null || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) walkAst(item, visit);
    return;
  }
  if (typeof node.kind === 'string') visit(node);
  for (const value of Object.values(node)) {
    if (value !== null && typeof value === 'object') walkAst(value, visit);
  }
}
