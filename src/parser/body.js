// L003-parser, bodies and literals: a body is literals separated by `;` or a newline (a rule body) or by nothing
// at all (a query); a literal is a keyword literal (`not`, `some`, `every`, the `literal` table's entries) or an
// expression, optionally `=`/`:=` a second term, then `with` modifiers, then `and`/`or` when the module enables them.

import { syntaxOf } from '../core/registry.js';
import { ASSIGN, UNIFY, tokenKey } from '../core/syntax.js';
import { builtinRef, callOf } from './term.js';

/**
 * parseBody(p, close): the literals up to the token whose key is `close` (`eof` for a query, `}` for a rule body).
 * A query's literals need no separator (and may not end in `;`); a rule body's literals are separated by `;` or a
 * newline (`nl` on the next token), and a trailing `;` is allowed. An empty body parses to no literals.
 */
export function parseBody(p, close) {
  const body = [];
  const isQuery = close === 'eof';
  for (;;) {
    if (p.at(close)) break;
    body.push(parseLiteral(p));
    if (isQuery) {
      if (p.accept(';')) {
        if (p.at('eof')) p.fail('expected literal');
        continue;
      }
      if (p.at('eof')) break;
      continue;
    }
    if (p.accept(';')) {
      if (p.at('}')) break;
      continue;
    }
    if (p.at('}')) break;
    if (p.peek().nl) continue;
    p.fail('expected ; or }');
  }
  return body;
}

/** parseQueryBody(p): the body of the whole query text (a body closed by `eof`). */
export function parseQueryBody(p) {
  return parseBody(p, 'eof');
}

/**
 * parseLiteral(p): one literal. A keyword literal comes from the `literal` table (`not`, `some`, `every`); else an
 * expression: a term, optionally `=`/`:=` and a second term (a Call of `eq`/`assign`), then `with <ref> as <term>`
 * modifiers, then `and`/`or` when the module enables them (the `logic` table). The literal's `text` is its source
 * text, newlines and all, which the result set shows for the query's expressions.
 */
export function parseLiteral(p) {
  const startTok = p.peek();
  const key = tokenKey(startTok);
  const literalFn = syntaxOf('literal', key);
  if (literalFn !== undefined) return literalFn(p);
  const first = p.parseTerm(0, true);
  let term = first;
  if (p.at('=') || p.at(':=')) {
    const opTok = p.next();
    const second = p.parseTerm(0, false);
    const builtin = opTok.value === ':=' ? ASSIGN : UNIFY;
    term = callOf(builtinRef(builtin), [first, second], opTok.value, p.text(startTok));
  }
  const lit = { kind: 'Expr', term, negated: false, with: [], text: '' };
  // A `with` modifier follows the literal's term — but a `with` followed adjacently by a ref suffix is the next
  // literal's head (`with.foo`), not a modifier, so the literal ends here.
  while (p.at('with')) {
    const withTok = p.peek();
    const after = p.peek(1);
    if (after !== undefined && after.start === withTok.end && (tokenKey(after) === '.' || tokenKey(after) === '[' || tokenKey(after) === '(')) {
      break;
    }
    p.next();
    const target = p.parseTerm(0, false);
    p.expect('as');
    const value = p.parseTerm(0, false);
    lit.with.push({ target, value });
  }
  const logicTok = p.peek();
  if (
    logicTok.type === 'ident' &&
    (logicTok.value === 'and' || logicTok.value === 'or') &&
    p.logic.has(logicTok.value)
  ) {
    const logicFn = syntaxOf('logic', logicTok.value);
    if (logicFn !== undefined) return logicFn(p, lit);
    p.fail(`unexpected ${logicTok.value}`);
  }
  lit.text = p.text(startTok);
  return lit;
}
