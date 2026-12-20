// L021-not: Negation: `not expr`, undefined as true. Its row is in DESIGN.md "Leaves".
//
// A negated literal holds once, exactly when its expression has no solution under the
// bindings around it; an undefined expression therefore makes it hold, and nothing it
// binds inside escapes. The lifting of calls and dynamic refs out of the expression
// (OPA's RewriteExprTerms / RewriteDynamicTerms) and the keyword-import reading live
// in core/negation.js and core/negation-lift.js, which intercept negated `Expr`
// literals; a negated explicit body or group (`not { … }`, `not (…)`, under
// `import future.keywords.not`, `future.keywords` or `rego.v2`) is read and answered
// by the logic-ops leaf through the `logic` table's `not` entry, which this parse
// function hands over to. Without that import, `not { … }` is a negated set or object
// term and `not (…)` a negated parenthesised term, as OPA reads them.

import { evalBody, evalLiteral, intercept } from '../core/eval.js';
import '../core/negation.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';
import { ASSIGN, UNIFY } from '../core/syntax.js';
import { makeBuiltinRef, tryCommaIn } from '../parser/expr.js';
import { notBodyEnabled } from './logic-ops/parse.js';

// One plain expression literal after the `not`: a term, then `=` or `:=` and a second
// term, as the parser core reads an unnegated one.
function parseNegated(p, token) {
  if ((p.at('{') || p.at('(')) && notBodyEnabled(p)) {
    const logicNot = syntaxOf('logic', 'not');
    if (logicNot !== undefined) return logicNot(p, null, token);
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

/**
 * The envs under which the negated literal `literal` holds: `env` once when the
 * literal without its negation has no solution. A negated call or `false` is answered
 * by core/negation.js's lifting intercept in front of this; a negated `And`/`Or` by
 * the logic-ops leaf's. This is the plain reading both stand in front of.
 */
// Whether `solutions` yields at least one env, closing it either way so nothing
// it bound on the way escapes.
function hasSolution(solutions) {
  const it = solutions[Symbol.iterator]();
  const any = !it.next().done;
  it.return?.();
  return any;
}

function* evalNot(literal, env) {
  const grouped = literal.kind === 'And' || literal.kind === 'Or';
  const body = literal.kind === 'And' ? [...literal.left, ...literal.right] : literal.left;
  const solutions = grouped ? evalBody(body, env) : evalLiteral({ ...literal, negated: false }, env);
  if (!hasSolution(solutions)) yield env;
}

defineSyntax('literal', 'not', parseNegated);
defineNode('Not', evalNot);
intercept('literal', 'Not', (literal, env, next) => (
  literal.kind === 'And' || literal.kind === 'Or' || literal.kind === 'Expr' ? next() : evalNot(literal, env)
));
