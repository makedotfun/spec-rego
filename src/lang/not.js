// L021-not: Negation: `not expr`, undefined as true (DESIGN.md "Leaves"). The literal holds exactly when the
// expression has no solution under the bindings around it: a false or undefined expression makes it hold, a
// defined non-false one makes it fail, and nothing the expression binds escapes it. What OPA's compiler takes
// out of a negated expression is evaluated first, outside the negation, binding the variables of its refs in
// the body around it (`not input.a[x]` binds x there); in a module that imports the keyword
// (`future.keywords.not`, all of `future.keywords`, `rego.v2`) all of it is evaluated inside instead, so an
// undefined part makes the literal hold. That evaluation is core/negation.js, shared with the constructs whose
// bodies hold negations; this leaf registers it as the `Not` node and reads the literal.
//
// `not { … }` and `not (…)` in a module that enables them are the explicit-body and grouping forms: the logic
// leaf's `not` entry (registered under the `logic` syntax table for this hand-over) reads them, with any
// `with` modifiers and `and`/`or` chain that follow. Everywhere else `{` opens a set or object term and `(`
// a parenthesised term, as in a query, which imports nothing. A plain negated literal is one expression: a
// term, optionally `=` or `:=` and a second term (an assignment inside is the locals stage's compile error),
// with `with` modifiers read by the parser core after it, as for any literal.

import { evalLiteral } from '../core/eval.js';
import { evalNot } from '../core/negation.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';
import { enableBareFuture, notBodyEnabled, parsePlainLiteral } from './logic-ops/parse.js';

/** The `not` literal at `token`, already consumed: a body or group where enabled, else a negated expression. */
function parseNot(p, token) {
  // `import future.keywords` enables `and`/`or` too, so a chain after a plain negated
  // expression (`not input.b and input.a`) is read by the parser core as one literal.
  enableBareFuture(p);
  const next = p.peek();
  if ((next.value === '{' || next.value === '(') && notBodyEnabled(p)) {
    const logicNot = syntaxOf('logic', 'not');
    if (logicNot !== undefined) return logicNot(p, null, token);
  }
  const inner = parsePlainLiteral(p, token);
  return { ...inner, negated: true, text: p.text(token) };
}

defineSyntax('literal', 'not', parseNot);

/**
 * The envs under which a negated literal holds. A negated expression is core/negation.js's; a negated
 * explicit body or group is an `And`/`Or` literal, whose own evaluator decides it.
 */
function* evaluateNot(literal, env) {
  if (literal.kind === 'Expr') yield* evalNot(literal, env);
  else yield* evalLiteral(literal, env);
}

defineNode('Not', evaluateNot);
