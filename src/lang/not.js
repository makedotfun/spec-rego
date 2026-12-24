// L021-not: Negation: `not expr`, undefined as true (DESIGN.md "Leaves" and "Evaluation"). A negated literal
// holds exactly when the literal under it does not: its term is undefined, or every value it takes is `false`,
// or a unification under it has no solution. It binds nothing: the variables of the negated literal are read
// from the env around it, and whatever they would bind inside stays inside. An error the inner literal raises
// (a conflict, a strict builtin error) is the query's error, as OPA reports it; a non-strict builtin error
// leaves the call undefined, so the negation holds.
//
// The core this leaf lands over answers a negated literal itself, refusing every call and `false` under `not`;
// the leaf's evaluator stands in front of it (core/eval.js intercept), and its parse function reads the
// literal after `not` where the seed's stub fell back to the parser core.

import { evalLiteral, intercept } from '../core/eval.js';
import { defineNode, defineSyntax } from '../core/registry.js';
import { ASSIGN, UNIFY } from '../core/syntax.js';
import { makeBuiltinRef, tryCommaIn } from '../parser/expr.js';

// The literal after `not` (the token is consumed): one expression, a term with an optional `=` or `:=`
// second term, as a plain body literal reads. `with` modifiers and any `and`/`or` after it are the parser
// core's, appended to the literal this returns.
function parseNot(p, start) {
  let term = tryCommaIn(p, p.parseTerm());
  if (p.at('=') || p.at(':=')) {
    const op = p.next();
    const args = [term, p.parseTerm()];
    const fn = makeBuiltinRef(op.value === ':=' ? ASSIGN : UNIFY);
    term = { kind: 'Call', text: p.text(start), fn, args, target: null, infix: op.value };
  }
  return { kind: 'Expr', text: p.text(start), term, negated: true, with: [] };
}

// The envs under which a negated literal holds: the env itself, once, when the literal stripped of its
// negation has no env at all. Only the first inner env is asked for, so a negated iteration stops at its
// first solution, and no binding made inside escapes.
function* evalNot(literal, env) {
  const inner = evalLiteral({ ...literal, negated: false }, env)[Symbol.iterator]();
  try {
    if (inner.next().done) yield env;
  } finally {
    inner.return?.();
  }
}

defineSyntax('literal', 'not', parseNot);
defineNode('Not', evalNot);
intercept('literal', 'Not', (literal, env) => evalNot(literal, env));
