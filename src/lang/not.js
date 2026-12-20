// L021-not: Negation: `not expr`, undefined as true (DESIGN.md "Leaves" and "Evaluation"). A negated literal
// holds, once and with the bindings around it unchanged, exactly when the expression it negates has no solution
// under those bindings: the expression is false, or it is undefined. What OPA's compiler takes out of the
// expression before the negation runs is evaluated first, outside it, so an undefined part there leaves the whole
// literal undefined instead (`not input.missing == 1` in a query), while a part left inside makes it hold
// (`not input.missing = 1`); in a module that imports the keyword (`future.keywords.not`, all of
// `future.keywords`, `rego.v2`) all of it is evaluated inside, so an undefined part makes it hold. That reading
// of a negated expression is the core's (core/negation.js, standing in front of the evaluator's own answer for a
// negated literal); a negated explicit body or group, `not { … }` and `not (…)` under those imports, is an
// `And`/`Or` with `negated` set, read and answered by L037-logic-ops, whose `not` entry of the `logic` table
// this literal hands those two forms to. Every other form is read here as the parser core reads a plain
// expression literal — a term (the comma form of `in` included), then optionally `=` or `:=` and a second
// term — with `negated` set on it. A `with` after it is the parser core's, kept on the literal, and an
// `and`/`or` after it is the logic table's, binding looser than the `not`.
//
// The variables of a negated expression are bound around it, never by it: a variable only it would bind is the
// safety stage's unsafe-variable error, and `:=` inside it is the locals stage's `cannot assign vars inside
// negated expression`. `some` and `every` cannot be negated: neither is a term, so `not some …` and
// `not every …` are parse errors, as a second `not` is.

import { evalLiteral } from '../core/eval.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';
import { ASSIGN, UNIFY } from '../core/syntax.js';
import { makeBuiltinRef, tryCommaIn } from '../parser/expr.js';

/**
 * The literal at the `not` token the parser core has just consumed: a negated explicit body or group handed to
 * the `logic` table's `not` entry when the next token opens one, else a negated plain expression.
 */
function parseNot(p, token) {
  if (p.at('(') || p.at('{')) {
    const logicNot = syntaxOf('logic', 'not');
    if (logicNot !== undefined) return logicNot(p, null, token);
  }
  const left = tryCommaIn(p, p.parseTerm(0));
  let term = left;
  if (p.at('=') || p.at(':=')) {
    const op = p.next();
    const fn = makeBuiltinRef(op.value === ':=' ? ASSIGN : UNIFY);
    term = { kind: 'Call', text: p.text(token), fn, args: [left, p.parseTerm(0)], target: null, infix: op.value };
  }
  return { kind: 'Expr', text: p.text(token), term, negated: true, with: [] };
}

/**
 * The envs under which the negated literal `literal` holds: `env` itself, once, when the literal without its
 * negation has no solution under `env`, and no env when it has one. The first solution settles it, so no
 * further one is read; an error the inner literal raises (a conflict, a strict builtin error) is this
 * literal's too. A negated expression's own reading, with what is taken out of it evaluated outside, stands in
 * front of this in the core, and a negated `And`/`Or` is answered by its own leaf likewise.
 */
function* evalNot(literal, env) {
  const inner = { ...literal, negated: false };
  const solutions = evalLiteral(inner, env)[Symbol.iterator]();
  const any = !solutions.next().done;
  solutions.return?.();
  if (!any) yield env;
}

defineSyntax('literal', 'not', parseNot);
defineNode('Not', evalNot);
