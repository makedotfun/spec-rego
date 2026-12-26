// L021-not: Negation: `not expr`, undefined as true (DESIGN.md "Leaves"). The literal holds once,
// binding nothing of its own, exactly when the expression has no solution under the bindings around
// it: an undefined or `false` expression makes it hold, any other value makes it fail. What OPA's
// compiler lifts out of the expression is evaluated outside the negation first (core/negation.js,
// imported here so this leaf stands on it), so `not input.missing == 1` in a query is itself
// undefined while `not input.missing = 1` holds; in a module that imports the keyword
// (`future.keywords.not`, `future.keywords`, `rego.v2`) all of it is evaluated inside instead.
// Assigning inside a negation is OPA's compile error (`cannot assign vars inside negated
// expression`, the locals stage's), and a variable only the negated expression would bind is unsafe.
//
// Parsing: the parser core hands this leaf the literal at its `not` token. A plain negated
// expression is one expression literal (a term, the comma form of `in`, then `=` or `:=` and a
// second term) marked negated, its `with` modifiers and any `and`/`or` chain left to the core.
// Where the logic leaf is registered, its `not` entry reads the literal instead: it alone knows
// the explicit body `not { … }` and the group `not (…)` a module that imports the keyword allows
// (and reads a negated set or parenthesised term plainly where it does not), a `with` on the
// negated operand, and a chain after it, `not { … } and …` included.

import { evalLiteral } from '../core/eval.js';
import '../core/negation.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';
import { ASSIGN, UNIFY } from '../core/syntax.js';
import { makeBuiltinRef, tryCommaIn } from '../parser/expr.js';

// One plain negated expression, as the parser core reads an expression literal: a term (the comma
// form of `in` included), then optionally `=` or `:=` and a second term.
function parsePlainNot(p, token) {
  let term = tryCommaIn(p, p.parseTerm(0));
  if (p.at('=') || p.at(':=')) {
    const op = p.next();
    const right = p.parseTerm(0);
    term = {
      kind: 'Call',
      text: p.text(token),
      fn: makeBuiltinRef(op.value === ':=' ? ASSIGN : UNIFY),
      args: [term, right],
      target: null,
      infix: op.value,
    };
  }
  return { kind: 'Expr', text: p.text(token), term, negated: true, with: [] };
}

function parseNot(p, token) {
  const logicNot = syntaxOf('logic', 'not');
  return logicNot === undefined ? parsePlainNot(p, token) : logicNot(p, null, token);
}

// The envs under which a negated literal holds: the surrounding env, once, when the literal without
// its negation has no solution under it. The core's negation intercept answers expression literals
// (with what OPA lifts out of them) and the logic leaf its `And`/`Or`; this is the node's own
// reading for any other negated literal.
function* evalNot(literal, env) {
  const inner = { ...literal, negated: false };
  const solutions = evalLiteral(inner, env)[Symbol.iterator]();
  const found = !solutions.next().done;
  solutions.return?.();
  if (!found) yield env;
}

defineSyntax('literal', 'not', parseNot);
defineNode('Not', evalNot);
