// L021-not: Negation: `not expr`, undefined as true. Its row is in DESIGN.md "Leaves".
//
// OPA's negation (topdown evalNegation): the inner expression is evaluated with the variables bound outside
// it; when it is undefined or false the negated literal holds and binds nothing, and when it holds for some
// binding the negated literal is undefined. An error of the inner expression -- a rule conflict, a builtin
// error under strict -- is the query's error, not a success of the negation; without strict a builtin error
// leaves the inner expression undefined, so the negation holds, as the evaluator's builtin path already
// decides before the error reaches here.
//
// The parser core's fallback reads `not` while this leaf is a stub, and the evaluation core answers a negated
// literal in a reduced way (a call or a false constant inside is simply undefined). This module registers the
// syntax itself -- the same reading: one expression, a `k, v in xs` membership or an `=`/`:=` call included --
// and stands in front of the core's negated-literal evaluation (core/eval.js intercept) with the rule above.

import { evalLiteral, intercept } from '../core/eval.js';
import { defineNode, defineSyntax } from '../core/registry.js';
import { ASSIGN, UNIFY } from '../core/syntax.js';
import { makeBuiltinRef, tryCommaIn } from '../parser/expr.js';

function parseNot(p, start) {
  let term = tryCommaIn(p, p.parseTerm(0));
  if (p.at('=') || p.at(':=')) {
    const op = p.next();
    const right = p.parseTerm(0);
    term = {
      kind: 'Call',
      text: p.text(start),
      fn: makeBuiltinRef(op.value === ':=' ? ASSIGN : UNIFY),
      args: [term, right],
      target: null,
      infix: op.value,
    };
  }
  return { kind: 'Expr', text: p.text(start), term, negated: true, with: [] };
}

function* evalNot(literal, env) {
  const inner = { ...literal, negated: false };
  const it = evalLiteral(inner, env)[Symbol.iterator]();
  const any = !it.next().done;
  it.return?.();
  if (!any) yield env;
}

defineSyntax('literal', 'not', parseNot);
defineNode('Not', evalNot);
intercept('literal', 'Not', (literal, env) => evalNot(literal, env));
