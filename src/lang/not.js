// L021-not: Negation: `not expr`, undefined as true (DESIGN.md "Leaves" and
// "Evaluation"). A negated literal holds exactly when the expression under it
// has no solution under the bindings around it: undefined, `false` and (outside
// strict mode) a builtin failure all leave it without one, so the negation
// holds, once, yielding the environment around it unchanged. What OPA's
// compiler takes out of a negated expression to evaluate outside it (nested
// calls, the refs among a ref's segments) is core/negation.js with
// core/negation-lift.js; importing it here is what puts that evaluation in
// front of the core's reduced answer (a negated call never holding), for this
// leaf as for the landed leaves whose constructs hold negations.
//
// Parsing: the parser core hands this leaf the `not` token, already consumed.
// A standalone `not { … }` / `not (…)` is a negated body or group where the
// module enables it (`import rego.v2`, `import future.keywords.not`, or
// `import future.keywords`), and L037-logic-ops registers that reading under
// the `logic` table's `not` key for this leaf to hand over to; it also reads
// a plain negated expression, a trailing `with`, and an `and`/`or` chain
// after either form. Where that entry is absent, one plain expression literal
// is read here as the core reads one (a term, the `k, v in xs` comma form,
// then `=` or `:=` and a second term) with `negated` set, and a following
// `with` is the core's, applying to the negated literal as a whole. An
// assignment under `not` is read as one, and the locals stage refuses it
// (`cannot assign vars inside negated expression`), as OPA does.

import '../core/negation.js';

import { evalLiteral } from '../core/eval.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';
import { ASSIGN, UNIFY } from '../core/syntax.js';
import { makeBuiltinRef, tryCommaIn } from '../parser/expr.js';

/** The negated literal at the `not` token the parser core has consumed. */
function parseNot(p, token) {
  const logicNot = syntaxOf('logic', 'not');
  if (logicNot !== undefined) return logicNot(p, null, token);
  const left = tryCommaIn(p, p.parseTerm(0));
  const op = p.at('=') || p.at(':=') ? p.next() : null;
  const term = op === null ? left : {
    kind: 'Call',
    text: p.text(token),
    fn: makeBuiltinRef(op.value === ':=' ? ASSIGN : UNIFY),
    args: [left, p.parseTerm(0)],
    target: null,
    infix: op.value,
  };
  return { kind: 'Expr', text: p.text(token), term, negated: true, with: [] };
}

defineSyntax('literal', 'not', parseNot);

// The `Not` evaluator: a negated literal, evaluated as evalLiteral evaluates
// one (the negation intercept for a plain expression, L037's for a negated
// `And`/`Or`), so this entry and the literal route cannot disagree.
defineNode('Not', (literal, env) => evalLiteral({ ...literal, negated: true, with: literal.with ?? [] }, env));
