// L021-not: Negation: `not expr` and `not { body }` (DESIGN.md "Leaves" and "Evaluation"). A negated literal
// holds exactly when what it negates does not: the inner expression is undefined or false, or the explicit body
// has no way to hold. It yields the environment it was given, once, or nothing; bindings made inside the
// negation never escape, and only the first way the inner literal holds is ever asked for. An error inside (a
// conflict, a builtin error under strict) is the query's error, as OPA's topdown negation halts on it.
//
// The evaluation core's fallback refuses a negated call and `not false` outright, so this leaf's evaluator
// stands in front of it (core/eval.js intercept). Parsing mirrors the parser core's keyword fallback for
// `not expr` (the same term, the same `=`/`:=` call, `k, v in xs` left to the membership leaf's infix entry),
// and adds the explicit body, which rides a negated `And` literal: resolution and the compile checks walk its
// body as they walk any other, and stripping `negated` leaves the conjunction the body is.

import { evalLiteral, intercept } from '../core/eval.js';
import { defineNode, defineSyntax } from '../core/registry.js';
import { ASSIGN, UNIFY } from '../core/syntax.js';
import { makeBuiltinRef, tryCommaIn } from '../parser/expr.js';

function parseNot(p, token) {
  if (p.at('{')) {
    p.next();
    const body = p.parseBody('}');
    if (body.length === 0) p.fail('unexpected } token');
    return { kind: 'And', text: p.text(token), left: body, right: [], negated: true, with: [] };
  }
  let term = tryCommaIn(p, p.parseTerm(0));
  if (p.at('=') || p.at(':=')) {
    const op = p.next();
    const right = p.parseTerm(0);
    const fn = makeBuiltinRef(op.value === ':=' ? ASSIGN : UNIFY);
    term = { kind: 'Call', text: p.text(token), fn, args: [term, right], target: null, infix: op.value };
  }
  return { kind: 'Expr', text: p.text(token), term, negated: true, with: [] };
}

function* evalNot(literal, env) {
  const inner = { ...literal, negated: false };
  const it = evalLiteral(inner, env)[Symbol.iterator]();
  const holds = !it.next().done;
  it.return?.();
  if (!holds) yield env;
}

defineSyntax('literal', 'not', parseNot);
defineNode('Not', evalNot);
intercept('literal', 'Not', (literal, env) => evalNot(literal, env));
