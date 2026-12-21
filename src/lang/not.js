// L021-not: Negation: `not expr`, undefined as true (DESIGN.md "Leaves"). The literal holds once, binding
// nothing, exactly when the expression after `not` has no solution under the bindings around it: a value of
// `false`, and undefined (no value at all), both make it hold; any other value, once, makes it fail. Variables
// the expression would bind are its own: safety (L031) requires the ones it reads to be bound around it (or
// reorders the body so they are), and nothing bound inside is visible after it.
//
// Reading: a plain negated expression is one expression literal -- a term, then optionally `=` or `:=` and a
// second term -- marked negated; the `with` modifiers and any `and`/`or` after it belong to the literal as a
// whole and are read by the parser core. `not { … }` (an explicit body) and `not (…)` (a group) stand where
// this parse function would read a term, so they are handed to the `logic` table's `not` entry (L037-logic-ops),
// which reads them as a body or a group in a module that enables them (`import future.keywords.not`, all of
// `future.keywords`, or `import rego.v2`) and as a negated set or parenthesised term otherwise. `some` and
// `every` are no negated expression: `not some x` and `not every …` are parse errors, as is `not not …`.
//
// Evaluation is core/negation.js's intercept, imported here so it stands in front of the seed core's negated
// literal (which answers a negated call as never holding) whether or not another leaf has imported it first:
// what OPA's compiler takes out of the expression is evaluated outside the negation, binding the variables of
// its refs there, and the rest must have no solution; in a module that imports the keyword all of it is
// evaluated inside, so an undefined part makes the literal hold. A negated `And`/`Or` from the logic entry is
// that leaf's evaluator, registered after this one and asked first.

import '../core/negation.js';
import { evalLiteral } from '../core/eval.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';
import { ASSIGN, UNIFY } from '../core/syntax.js';
import { makeBuiltinRef, tryCommaIn } from '../parser/expr.js';

function parseNot(p, token) {
  if (p.at('{') || p.at('(')) {
    const logicNot = syntaxOf('logic', 'not');
    if (logicNot !== undefined) return logicNot(p, null, token);
  }
  let term = tryCommaIn(p, p.parseTerm(0));
  if (p.at('=') || p.at(':=')) {
    const op = p.next();
    const right = p.parseTerm(0);
    const fnName = op.value === ':=' ? ASSIGN : UNIFY;
    term = {
      kind: 'Call', text: p.text(token), fn: makeBuiltinRef(fnName), args: [term, right], target: null, infix: op.value,
    };
  }
  return { kind: 'Expr', text: p.text(token), term, negated: true, with: [] };
}

defineSyntax('literal', 'not', parseNot);

// The node entry, for a caller that asks the registry directly: the literal holds once, with `env` unchanged,
// when the same literal unnegated has no solution. Through evalLiteral the intercept above answers instead,
// with OPA's lifting of the expression's parts.
function* evalNot(literal, env) {
  const inner = { ...literal, negated: false };
  const solutions = evalLiteral(inner, env)[Symbol.iterator]();
  const found = !solutions.next().done;
  solutions.return?.();
  if (!found) yield env;
}

defineNode('Not', evalNot);
