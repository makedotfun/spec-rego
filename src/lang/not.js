// L021-not: Negation: `not expr`, undefined as true (DESIGN.md "Leaves" and "Evaluation"). The literal holds
// once, binding nothing of its own, exactly when the expression has no solution under the bindings around it:
// a false or undefined expression makes it hold, and what OPA's compiler lifts out of the expression (the calls
// and refs of core/negation-lift.js) is evaluated outside it first, binding the variables of its refs in the
// body around it. In a module importing the keyword (`future.keywords.not`, `future.keywords`, `rego.v2`) all
// of it is evaluated inside the negation instead. That evaluation is core/negation.js, which this leaf wires
// in; the parse here reads the plain expression, and hands `not { … }` / `not (…)` to the logic leaf's entry
// (L037-logic-ops) where the module enables a negated body.

import '../core/negation.js';
import { evalLiteral } from '../core/eval.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';
import { notBodyEnabled, parsePlainLiteral } from './logic-ops/parse.js';

// The literal at the `not` token the parser core consumed: a negated body or group where the module enables
// one, else the negated plain expression (`not x = 1`, `not f(x)`, `not input.missing`).
function parseNot(p, token) {
  if ((p.at('{') || p.at('(')) && notBodyEnabled(p)) {
    const logicNot = syntaxOf('logic', 'not');
    if (logicNot !== undefined) return logicNot(p, null, token);
  }
  return { ...parsePlainLiteral(p, token), negated: true, text: p.text(token) };
}

defineSyntax('literal', 'not', parseNot);

// The `Not` node entry: the envs under which a negated literal holds, through evalLiteral's negation
// (core/negation.js), which strips the negation and evaluates the rest.
function* evalNot(literal, env) {
  yield* evalLiteral({ ...literal, negated: true }, env);
}

defineNode('Not', evalNot);
