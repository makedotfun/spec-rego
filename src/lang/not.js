// L021-not: Negation: `not expr`, undefined as true (DESIGN.md "Leaves"). The literal holds once,
// binding nothing of its own, exactly when the expression has no solution under the bindings around
// it; what OPA's compiler takes out of the expression is evaluated outside the negation first
// (core/negation.js, which stands in front of the evaluation core's reduced answer for a negated
// literal and is imported by the leaves whose constructs hold negations).
//
// `not { … }` and `not (…)` are the logic-ops leaf's explicit body and grouping, read only where
// the module enables them (`import future.keywords.not`, `import future.keywords`, `import
// rego.v2`): that leaf registers them under the `logic` table's `not` key for this literal to
// hand over, and decides for itself whether the module enables them. Everywhere else a `{` or
// `(` after `not` starts the negated term itself, a set, object or parenthesised term.

import { evalLiteral, intercept } from '../core/eval.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';
import { ASSIGN, UNIFY } from '../core/syntax.js';
import { makeBuiltinRef, tryCommaIn } from '../parser/expr.js';

// One plain expression literal, as the parser core reads one: a term, then `=` or `:=` and a
// second term. `start` is the `not` token, already consumed by the parser core.
function parseNegated(p, start) {
  if (p.at('{') || p.at('(')) {
    const logicNot = syntaxOf('logic', 'not');
    if (logicNot !== undefined) return logicNot(p, null, start);
  }
  let term = tryCommaIn(p, p.parseTerm(0));
  if (p.at('=') || p.at(':=')) {
    const op = p.next();
    const right = p.parseTerm(0);
    const fnName = op.value === ':=' ? ASSIGN : UNIFY;
    term = { kind: 'Call', text: p.text(start), fn: makeBuiltinRef(fnName), args: [term, right], target: null, infix: op.value };
  }
  return { kind: 'Expr', text: p.text(start), term, negated: true, with: [] };
}

/**
 * The envs under which the negated literal holds: `env` itself, once, when the literal without
 * its `not` has no solution under `env`. The core's negation (core/negation.js) stands in front
 * of this for a plain expression, evaluating what OPA takes out of it outside first; a negated
 * `And`/`Or` is the logic-ops leaf's, and a negated membership call the membership leaf's, each
 * registered after this one and so asked before it.
 */
function* evalNot(literal, env) {
  const inner = { ...literal, negated: false };
  const solutions = evalLiteral(inner, env)[Symbol.iterator]();
  const found = !solutions.next().done;
  solutions.return?.();
  if (!found) yield env;
}

defineSyntax('literal', 'not', parseNegated);
defineNode('Not', evalNot);
intercept('literal', 'Not', (literal, env, next) => (literal.kind === 'Expr' ? next() : evalNot(literal, env)));
