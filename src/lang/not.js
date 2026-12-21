// L021-not: Negation: `not expr`, undefined as true. Its row is in DESIGN.md "Leaves".
//
// The literal holds once, binding nothing of its own, exactly when the expression after `not` has no solution
// under the bindings around it: a defined, non-false value makes it fail, and an undefined or false one makes
// it hold. What OPA's compiler takes out of a negated expression (RewriteExprTerms) is evaluated outside the
// negation and binds its variables in the surrounding body; in a module that imports the keyword
// (`future.keywords.not`, all of `future.keywords`, `rego.v2`) all of it is evaluated inside instead. That
// evaluation is the shared core's (core/negation.js, core/negation-lift.js), imported here so a plain negated
// expression is answered by it; a negated explicit body or group (`not { ... }`, `not (...)`) is the logic
// operators' (L037), handed over through the `logic` table's `not` entry when the next token opens one.

import '../core/negation.js';
import { evalLiteral } from '../core/eval.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';
import { ASSIGN, UNIFY } from '../core/syntax.js';
import { makeBuiltinRef, tryCommaIn } from '../parser/expr.js';

// The `not` entry of the literal table. `token` is the `not` token, already consumed; the parser stands
// before the negated expression, an explicit body, or a group.
function parseNot(p, token) {
  const next = p.peek();
  if (next.value === '{' || next.value === '(') {
    const logicNot = syntaxOf('logic', 'not');
    if (logicNot !== undefined) return logicNot(p, null, token);
  }
  let term = tryCommaIn(p, p.parseTerm(0));
  if (p.at('=') || p.at(':=')) {
    const op = p.next();
    const right = p.parseTerm(0);
    const fnName = op.value === ':=' ? ASSIGN : UNIFY;
    term = { kind: 'Call', text: p.text(token), fn: makeBuiltinRef(fnName), args: [term, right], target: null, infix: op.value };
  }
  return { kind: 'Expr', text: p.text(token), term, negated: true, with: [] };
}

defineSyntax('literal', 'not', parseNot);

// The node entry: a negated literal's envs, as evalLiteral answers them (the core's negation intercept in
// front of it, the logic operators' for a negated body or group).
defineNode('Not', (literal, env) => evalLiteral(literal, env));
