// L021-not: Negation: `not expr`, undefined as true (DESIGN.md "Leaves" and "Evaluation").
//
// A negated literal holds exactly when the expression it negates does not: the inner expression is undefined,
// or every value it takes is false. The inner expression is evaluated under the variables bound around it, and
// nothing it binds escapes: the literal yields the environment it was given, unchanged, or nothing. Only the
// first way the inner expression can hold is asked for, so a negation over an expression with many values
// costs one step of it. An error the inner expression raises is OPA's answer as anywhere else: a builtin error
// the evaluation core sets aside makes the inner expression undefined, so the negation holds, and a conflict
// or a strict builtin error stops the query. Assigning inside a negation is refused by the locals stage
// (L012-assign), as OPA refuses it.

import { evalLiteral, intercept } from '../core/eval.js';
import { defineNode, defineSyntax } from '../core/registry.js';
import { ASSIGN, UNIFY } from '../core/syntax.js';
import { makeBuiltinRef, tryCommaIn } from '../parser/expr.js';

// The literal after `not`: one expression, an `=` or `:=` call included, read as the parser reads a plain
// literal, and marked negated. A `with` modifier after it is the parser core's, as for any literal.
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
  let holds;
  try {
    holds = !it.next().done;
  } finally {
    it.return?.();
  }
  if (!holds) yield env;
}

defineSyntax('literal', 'not', parseNot);
defineNode('Not', evalNot);
intercept('literal', 'Not', (literal, env) => evalNot(literal, env));
