// The parser's bodies and literals (L003-parser). A body is literals
// separated by `;` or by a newline, between `{` and `}` (or a query's whole
// text). A query's literals need no separator at all, but a query may not end
// in `;`. A literal is a keyword literal (the `literal` table: `not`, `some`,
// `every`), else an expression: a term, then optionally `=` or `:=` and a
// second term (the Call of `eq` or `assign`), then any `with <ref> as <term>`
// modifiers, then, in a module that enables them, `and`/`or` (the `logic`
// table).

import { ASSIGN, UNIFY, tokenKey } from '../core/syntax.js';
import { syntaxOf } from '../core/registry.js';
import { callOf, fnRef, inHandoff, refOf, varOf } from './terms.js';

/** The literals up to the token `close` (consumed). */
export function parseBody(p, close) {
  const body = [];
  if (p.at(close)) {
    p.next();
    return body;
  }
  for (;;) {
    body.push(parseLiteral(p));
    if (p.at(close)) {
      p.next();
      return body;
    }
    if (p.at(';')) {
      p.next();
      if (p.at(close)) return p.fail('a body must not end in ;');
      continue;
    }
    if (close === 'eof') continue;
    if (p.peek().nl) continue;
    return p.fail('a body separates its literals with ; or a newline');
  }
}

/** One body literal, modifiers included. */
export function parseLiteral(p) {
  const from = p.peek();
  const entry = syntaxOf('literal', tokenKey(p.peek()));
  if (entry !== undefined) {
    const token = p.next();
    const literal = entry(p, token);
    literal.text = p.text(from);
    return finishLiteral(p, literal, from);
  }
  let term = inHandoff(p, p.parseTerm(0));
  if (p.at('=') || p.at(':=')) {
    const op = p.next();
    const right = p.parseTerm(0);
    term = callOf(fnRef(op.value === '=' ? UNIFY : ASSIGN), [term, right], op.value, p.text(from));
  }
  const literal = { kind: 'Expr', term, negated: false, with: [], text: p.text(from) };
  return finishLiteral(p, literal, from);
}

/** A literal's `with` modifiers and, in a module that enables them, its
 *  `and`/`or` (the `logic` table's entry reads the rest). A `with` followed
 *  by a glued `.` starts a dotted name (`with.foo`), not a modifier. */
function finishLiteral(p, literal, from) {
  while (p.at('with') && !withName(p)) {
    p.next();
    const target = parseWithTarget(p);
    p.expect('as');
    literal.with.push({ target, value: p.parseTerm(0) });
  }
  const word = logicWord(p);
  if (word !== null) {
    const entry = syntaxOf('logic', word);
    if (entry === undefined) return p.fail(`${word} is not built here`);
    const token = p.next();
    const done = entry(p, literal, token);
    done.text = p.text(from);
    return done;
  }
  literal.text = p.text(from);
  return literal;
}

/** Whether the `with` at the cursor starts a dotted name (`with.foo`), not a modifier. */
function withName(p) {
  const next = p.peek(1);
  return next.type === 'punct' && next.value === '.' && next.start === p.peek().end;
}

/** The `and`/`or` word after a literal, when the module enables it, else null. */
function logicWord(p) {
  const token = p.peek();
  if (token.type !== 'ident') return null;
  if (token.value !== 'and' && token.value !== 'or') return null;
  if (p.module === null || !p.module.logic.includes(token.value)) return null;
  return token.value;
}

/** A `with` target: a ref (a bare name is a Ref with no path). */
function parseWithTarget(p) {
  const token = p.peek();
  if (token.type !== 'ident') return p.fail('a with target is a ref');
  p.next();
  const ref = p.parseRef(varOf(token.value, token.text));
  if (ref.kind === 'Ref') return ref;
  return refOf(ref, [], ref.text);
}
