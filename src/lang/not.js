// L021-not: Negation: `not expr`, undefined as true (DESIGN.md "Leaves"). The literal holds, once, exactly when
// the expression after `not` has no solution under the bindings around it: an undefined or false expression makes
// it hold, a defined true one makes it fail, and nothing the expression binds escapes. The evaluation itself is
// the core's (core/negation.js, imported here so its intercept stands in front of the seed core's): what this
// leaf reads is the literal's syntax. A plain `not expr` is an expression literal marked negated, `=` and `:=`
// included; a standalone `not { … }` or `not (…)` — an explicit body or a group, where the module enables it —
// is handed to the logic leaf's reader registered under the `logic` table's `not` key, which returns the body or
// group already marked negated. Without that reader, or where it does not apply, `{ … }` and `(…)` are read as
// the negated term they are in plain Rego v1 (a set, an object, a parenthesised term).

import '../core/negation.js';
import { evalBody, evalLiteral } from '../core/eval.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';
import { ASSIGN, UNIFY } from '../core/syntax.js';
import { makeBuiltinRef, tryCommaIn } from '../parser/expr.js';

// One plain expression literal after the `not`: a term, then `=` or `:=` and a second term, as the parser core
// reads one, marked negated.
function parseNegatedExpr(p, token) {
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
  const next = p.peek();
  if (next.value === '{' || next.value === '(') {
    const logicNot = syntaxOf('logic', 'not');
    if (logicNot !== undefined) {
      const mark = p.mark();
      try {
        return logicNot(p, null, token);
      } catch (err) {
        p.reset(mark);
        try {
          return parseNegatedExpr(p, token);
        } catch {
          throw err;
        }
      }
    }
  }
  return parseNegatedExpr(p, token);
}

// A `Not` node as a literal of its own: it holds once, binding nothing, when its inner literal (or body) has
// no solution under `env`. Negated literals of other kinds are the core's (core/negation.js).
function* evalNot(node, env) {
  const inner = node.body ?? [{ ...node, kind: node.inner ?? 'Expr', negated: false }];
  const solutions = (node.body ? evalBody(inner, env) : evalLiteral(inner[0], env))[Symbol.iterator]();
  const found = !solutions.next().done;
  solutions.return?.();
  if (!found) yield env;
}

defineSyntax('literal', 'not', parseNot);
defineNode('Not', evalNot);
