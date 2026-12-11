// L003-parser (bodies): bodies and literals (DESIGN.md "Parser", "Grammar"). parseBody(p, close) takes the literals
// up to the token `close` (consumed); parseLiteral(p) takes one literal: a keyword literal (not/some/every) from
// the syntax table, else a term with an optional `=`/`:=` second term, `with` modifiers, and `and`/`or` when the
// module enabled them. A query's literals need no separator but may not end in `;`; a rule's body needs `;` or
// a newline between its literals, and may end in `;` before `}`. A `:=` target named input or data is a variable,
// not the root document.

import { CODES, regoError } from '../core/errors.js';
import { ASSIGN, UNIFY } from '../core/syntax.js';
import { syntaxOf } from '../core/registry.js';
import { callOf, parseTerm, refOf } from './terms.js';

function parseFail(message) {
  throw regoError(CODES.parse, message);
}

/** parseBody(p, close): the literals up to the token `close` (consumed); `close` is '}' or 'eof'. */
export function parseBody(p, close) {
  const literals = [];
  for (;;) {
    if (p.at(close)) {
      p.next();
      return literals;
    }
    literals.push(parseLiteral(p));
    if (p.at(close)) {
      p.next();
      return literals;
    }
    if (p.at(';')) {
      p.next();
      if (p.at(close)) parseFail('unexpected ; at end of body');
      continue;
    }
    if (p.peek().nl) continue;
    if (close === 'eof') continue;
    parseFail('expected ; or }');
  }
}

/** The first term of a literal, with an optional `=`/`:=` second term, as a Call of eq or assign. */
function literalTerm(p, start) {
  let term = parseTerm(p, 0, true);
  if (p.at(':=')) {
    if (term.kind === 'Ref' && term.head.kind === 'Var' && (term.head.name === 'data' || term.head.name === 'input')
      && term.path.length === 0) {
      term = { kind: 'Var', text: term.text, name: term.head.name };
    }
  }
  if (p.at('=') || p.at(':=')) {
    const op = p.next();
    const rhs = parseTerm(p, 0, true);
    term = callOf(op.value === ':=' ? ASSIGN : UNIFY, [term, rhs], p.textFrom(start), null, op.text);
  }
  return term;
}

/** The `with` modifiers after a literal's term. */
function withModifiers(p) {
  const withMods = [];
  while (p.at('with')) {
    p.next();
    let target = parseTerm(p, 0, false);
    if (target.kind === 'Var') target = refOf(target, [], target.text);
    if (target.kind !== 'Ref') parseFail('expected a ref after with');
    p.expect('as');
    const value = parseTerm(p, 0, false);
    withMods.push({ target, value });
  }
  return withMods;
}

/** The literal `literal` with its `and`/`or` tail, when the module enabled it. */
function logicTail(p, literal) {
  if (p.inQuery || p.logic.length === 0) return literal;
  const tok = p.peek();
  if (tok.type !== 'ident' || (tok.value !== 'and' && tok.value !== 'or') || !p.logic.includes(tok.value)) return literal;
  const entry = syntaxOf('logic', tok.value);
  if (entry === undefined) parseFail(`logic ${tok.value} is not implemented`);
  return entry(p, literal, tok);
}

/** parseLiteral(p): one literal of the body or query. */
export function parseLiteral(p) {
  const start = p.peek();
  if (start.type === 'keyword' && (start.value === 'not' || start.value === 'some' || start.value === 'every')) {
    const after = p.peek(1);
    if (!(after.type === 'punct' && after.value === '.')) {
      const entry = syntaxOf('literal', start.value);
      if (entry === undefined) parseFail(`literal ${start.value} is not implemented`);
      return entry(p, start);
    }
  }
  const term = literalTerm(p, start);
  const literal = { kind: 'Expr', text: p.textFrom(start), term, negated: false, with: withModifiers(p) };
  return logicTail(p, literal);
}
