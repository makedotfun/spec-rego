// L021-not: Negation: `not expr`, undefined as true. Its row is in DESIGN.md "Leaves".
//
// A negated literal holds once, under the environment around it, exactly when its expression has no
// solution there: a `false` value and an undefined one (a missing ref, a builtin that failed without
// strict) both make it hold, and nothing the expression would have bound is bound after it. What OPA
// takes out of the expression and evaluates outside the negation (calls nested in it, the refs among
// a composite's elements or a call's arguments) is core/negation.js's, imported here so the `Not`
// intercept stands from this leaf on; a negated `x in xs` is L023-in's intercept in front of it, and
// a negated group or explicit body is L037-logic-ops'.
//
// The parse is one plain expression literal with `negated` set. The two forms that are not a plain
// expression are `not { ... }` and `not (...)` in a module that imports the keyword
// (`future.keywords.not`, all of `future.keywords`, or `rego.v2`): there the braces are an explicit
// body and the parentheses a group, which the `logic` table's `not` entry (L037) reads, so this
// parse hands over to it, asking L037's own `notBodyEnabled` whether the keyword stands. Without
// that import the braces are a set or object term and the parentheses a parenthesised term, negated
// as any other expression. `with` modifiers after the literal are the parser core's.

import { evalLiteral } from '../core/eval.js';
import '../core/negation.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';
import { notBodyEnabled, parsePlainLiteral } from './logic-ops/parse.js';

// The literal after `not`, whose token is already consumed: a body or group handed to the `logic`
// table where the keyword is imported, else one plain expression, negated.
function parseNot(p, token) {
  if ((p.at('(') || p.at('{')) && notBodyEnabled(p)) {
    const logicNot = syntaxOf('logic', 'not');
    if (logicNot !== undefined) return logicNot(p, null, token);
  }
  return { ...parsePlainLiteral(p, token), negated: true, text: p.text(token) };
}

defineSyntax('literal', 'not', parseNot);

// The environments under which a negated literal holds: `env` itself, once, when the literal without
// its negation has no solution under it. The `Not` intercept of core/negation.js decides a plain
// negated expression (with what OPA lifts out of it) before this is reached through evalLiteral, and
// L037's decides a negated group or body; this entry is the node's own evaluator.
function* evalNot(literal, env) {
  const solutions = evalLiteral({ ...literal, negated: false }, env)[Symbol.iterator]();
  const found = !solutions.next().done;
  solutions.return?.();
  if (!found) yield env;
}

defineNode('Not', evalNot);
