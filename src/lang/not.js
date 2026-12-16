// L021-not: Negation: `not expr`, undefined as true (DESIGN.md "Leaves"). The literal holds, once and binding
// nothing of its own, exactly when the expression has no solution under the bindings around it: a false or an
// undefined expression makes it hold, any solution makes it fail. What OPA's compiler takes out of the expression
// is evaluated outside the negation (core/negation.js, imported here so its reading stands in front of the seed
// core's), and in a module that imports the keyword (`future.keywords.not`, all of `future.keywords`, `rego.v2`)
// all of it is evaluated inside instead.
//
// `not { … }` and `not (…)` are an explicit body and a group where the keyword is imported, and a negated set,
// object or parenthesised term where it is not: both readings are the logic leaf's (its `logic` table's `not`
// entry, registered for this literal to hand over to), which decides by the module's imports. Every other
// negated literal is one plain expression, read as the parser core reads one: a term, then `=` or `:=` and a
// second term. A `with` after it, and an `and`/`or` chain after that, are the parser core's to attach.

import '../core/negation.js';
import { evalLiteral } from '../core/eval.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';
import { ASSIGN, UNIFY } from '../core/syntax.js';
import { makeBuiltinRef, tryCommaIn } from '../parser/expr.js';

// The negated literal at the `not` token: a body or a group handed to the logic leaf, else one plain expression
// with `negated` set.
function parseNot(p, token) {
  if (p.at('{') || p.at('(')) {
    const logicNot = syntaxOf('logic', 'not');
    if (logicNot !== undefined) return logicNot(p, null, token);
  }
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

// The envs under which a negated literal holds: the environment around it, once, when the literal without its
// `not` has no solution there. A negated expression is answered by core/negation.js in front of this, and a
// negated group or body by the logic leaf; this is the reading for any other negated literal kind.
function* evalNot(literal, env) {
  const inner = { ...literal, negated: false };
  const solutions = evalLiteral(inner, env)[Symbol.iterator]();
  const found = !solutions.next().done;
  solutions.return?.();
  if (!found) yield env;
}

defineSyntax('literal', 'not', parseNot);
defineNode('Not', evalNot);
