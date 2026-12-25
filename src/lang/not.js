// L021-not: Negation: `not expr`, undefined as true (DESIGN.md "Leaves").
//
// The literal holds, once and binding nothing of its own, exactly when the expression after
// `not` has no solution under the bindings around it: an undefined ref, a `false` value, a
// call that is undefined or answers `false`, a unification that cannot hold. What OPA's
// compiler takes out of a negated expression before the negation runs (the terms of its refs,
// evaluated outside and binding their variables there) is core/negation.js, imported here so
// the leaf carries it: it stands in front of the core's own answer for a negated literal,
// which is that a negated call never holds. A negated `and`/`or` group is L037-logic-ops's
// and a negated membership call is L023-in's; both stand in front of this in the intercept
// chain and decide their own literals.
//
// Parsing is OPA's: `not` reads one expression literal, a term with an optional `=` or `:=`
// and a second term (`not x = 1`, `not x in xs`, `not k, v in xs`). The `:=` form parses and
// is refused later, by the locals stage, as `cannot assign vars inside negated expression`.
// `not some …` and `not every …` are parse errors: OPA negates no declaration and no `every`.
// `not { … }` and `not (…)` are handed to the `logic` table's `not` entry, which reads them
// as an explicit body or a group where the module imports the keyword
// (`future.keywords.not`, `future.keywords`, `rego.v2`) and as a plain negated set, object
// or parenthesised term where it does not.

import { evalLiteral } from '../core/eval.js';
import '../core/negation.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';
import { ASSIGN, UNIFY } from '../core/syntax.js';
import { makeBuiltinRef, tryCommaIn } from '../parser/expr.js';

/** The negated literal after the `not` token the parser core has consumed. */
function parseNot(p, token) {
  if (p.at('(') || p.at('{')) {
    const logicNot = syntaxOf('logic', 'not');
    if (logicNot !== undefined) return logicNot(p, null, token);
  }
  if (p.at('some') || p.at('every')) p.fail(`unexpected ${p.peek().value} keyword`);
  const left = tryCommaIn(p, p.parseTerm(0));
  let term = left;
  if (p.at('=') || p.at(':=')) {
    const op = p.next();
    const right = p.parseTerm(0);
    term = {
      kind: 'Call',
      text: p.text(token),
      fn: makeBuiltinRef(op.value === ':=' ? ASSIGN : UNIFY),
      args: [left, right],
      target: null,
      infix: op.value,
    };
  }
  return { kind: 'Expr', text: p.text(token), term, negated: true, with: [] };
}

defineSyntax('literal', 'not', parseNot);

/**
 * The envs under which a negated literal holds: the env around it, once, when the literal
 * without its negation has no solution. The lifted reading core/negation.js registers in
 * front of the core's evalLiteral is what a body actually runs; this is the node's own
 * evaluator, for a caller that asks the registry for `Not` directly.
 */
function* evalNot(literal, env) {
  const inner = { ...literal, negated: false };
  const solutions = evalLiteral(inner, env)[Symbol.iterator]();
  const found = !solutions.next().done;
  solutions.return?.();
  if (!found) yield env;
}

defineNode('Not', evalNot);
