// L021-not: Negation: `not expr`, undefined as true (DESIGN.md "Leaves"). The negated literal holds once,
// binding nothing of its own, exactly when its expression has no solution under the bindings around it: a
// false or undefined expression makes it hold, a true or defined one makes it fail. What OPA's compiler
// takes out of the expression is evaluated outside first (core/negation.js, which this leaf brings in, as
// L025-every does for the negations its body may hold), so `not input.missing = 1` holds while a ref
// variable bound outside stays bound. In a module importing the keyword (`future.keywords.not`,
// `future.keywords`, `rego.v2`) the whole expression is read inside the negation instead, and
// `not { ... }` / `not (...)` are an explicit body or a group, read by the logic leaf's `not` entry;
// without the import those braces and parentheses are a set, object or parenthesised term as usual.

import '../core/negation.js';
import { evalLiteral } from '../core/eval.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';
import { ASSIGN, UNIFY } from '../core/syntax.js';
import { makeBuiltinRef, tryCommaIn } from '../parser/expr.js';

// The literal after `not`: an expression, with `=` and `:=` read as the calls they are, marked negated.
// A `{` or `(` first is handed to the logic leaf, which knows whether this module reads it as a body or
// a group; it stands the parser back on the `not` token, so it is given the literal's place in the chain.
function parseNot(p, token) {
  if (p.at('{') || p.at('(')) {
    const logicNot = syntaxOf('logic', 'not');
    if (logicNot !== undefined) return logicNot(p, null, token);
  }
  let term = tryCommaIn(p, p.parseTerm(0));
  if (p.at('=') || p.at(':=')) {
    const op = p.next();
    const fn = makeBuiltinRef(op.value === ':=' ? ASSIGN : UNIFY);
    term = { kind: 'Call', text: p.text(token), fn, args: [term, p.parseTerm(0)], target: null, infix: op.value };
  }
  return { kind: 'Expr', text: p.text(token), term, negated: true, with: [] };
}

// The envs under which a negated literal holds, for a caller that reaches the node entry directly: the
// expression, un-negated, has no solution. The literal path itself is core/negation.js's intercept,
// which also evaluates what OPA lifts out of the expression before the negation runs.
function* evalNot(literal, env) {
  const inner = { ...literal, negated: false };
  const solutions = evalLiteral(inner, env)[Symbol.iterator]();
  const found = !solutions.next().done;
  solutions.return?.();
  if (!found) yield env;
}

defineSyntax('literal', 'not', parseNot);
defineNode('Not', evalNot);
