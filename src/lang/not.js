// L021-not: Negation: `not expr`, undefined as true. Its row is in DESIGN.md "Leaves".
//
// OPA evaluates a negated expression by evaluating the inner expression under the bindings made so far:
// the negation holds exactly when the inner expression is undefined or false under every binding it can
// make (no env comes out of it), and then it binds nothing itself. An error the inner expression raises
// (a conflict, a strict builtin error, a compile-time refusal already raised) is the query's error, as
// in OPA: it is never swallowed into "undefined".
//
// The core's stopgap (core/eval.js evalNot) answers a negated call and `not false` as never holding, so
// this leaf intercepts the 'Not' literal in front of it and decides by the inner literal alone. The
// parser core's fallback reads the same literal; registering the syntax here makes the leaf own it.

import { evalLiteral, intercept } from '../core/eval.js';
import { defineNode, defineSyntax } from '../core/registry.js';
import { ASSIGN, UNIFY } from '../core/syntax.js';
import { makeBuiltinRef, tryCommaIn } from '../parser/expr.js';

// `not` is already consumed; `start` is its token. The inner literal is one expression literal,
// `=`/`:=` included (the locals stage refuses an assignment inside a negation, as OPA does), and
// `with` modifiers are the parser core's, appended after this returns.
function parseNot(p, start) {
  const term = tryCommaIn(p, p.parseTerm());
  let inner = term;
  if (p.at('=') || p.at(':=')) {
    const op = p.next();
    const args = [term, p.parseTerm()];
    const fn = makeBuiltinRef(op.value === ':=' ? ASSIGN : UNIFY);
    inner = { kind: 'Call', text: p.text(start), fn, args, target: null, infix: op.value };
  }
  return { kind: 'Expr', text: p.text(start), term: inner, negated: true, with: [] };
}

function* evalNot(literal, env) {
  const inner = { ...literal, negated: false };
  const it = evalLiteral(inner, env)[Symbol.iterator]();
  let any;
  try {
    any = !it.next().done;
  } finally {
    it.return?.();
  }
  if (!any) yield env;
}

defineSyntax('literal', 'not', parseNot);
defineNode('Not', evalNot);
intercept('literal', 'Not', (literal, env) => evalNot(literal, env));
