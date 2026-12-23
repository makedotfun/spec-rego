// L021-not: Negation: `not expr`, undefined as true (DESIGN.md "Leaves"). A negated literal holds,
// once and binding nothing of its own, exactly when the expression after `not` has no solution under
// the bindings around it: a `false` value, and an undefined ref, call or rule, all make it hold,
// while every other value (0, "", null, an empty collection) makes it fail. What OPA's compiler
// takes out of the expression before the negation runs (a nested call, a ref among a composite's
// elements or a call's arguments, the segments of a ref) is evaluated outside it instead, so an
// undefined part there leaves the literal itself undefined (`not input.missing == 1` in a query),
// and the variables of those refs are bound in the body around the negation. In a module that
// imports the keyword (`future.keywords.not`, all of `future.keywords`, `rego.v2`) all of it is
// evaluated inside the negation, so that same undefined part makes it hold. That evaluation is the
// core's (core/negation.js, in front of the evaluation core by intercept, with the `and`/`or`
// operands of L037-logic-ops and the membership calls of L023-in answered by their own leaves);
// this leaf reads the literal and registers its evaluator, which hands the literal to that path.
//
// The expression is a plain body expression: a term (a comma form `not k, v in xs` included), then
// optionally `=` or `:=` and a second term, as the parser core reads an unnegated one. `not` before
// `some`, `every` or another `not` is a parse error, and an assignment inside the negation is the
// compile error `cannot assign vars inside negated expression` (the locals and safety stages).
// In a module that imports the keyword, `not { … }` negates the whole explicit body in braces and
// `not (…)` the grouped literal in parentheses, `and`/`or` chains included; that reading is
// L037-logic-ops', registered under the `logic` table's `not` key for this literal to hand over
// to. Without the import, `not {1, 2}` negates a set term and `not (input.a)` a parenthesised
// term, and a query, which imports nothing, reads them so too. A `with` after the expression
// belongs to the negated literal as a whole, as the parser core attaches it.

import { walk } from '../core/ast-walk.js';
import { evalLiteral } from '../core/eval.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';
import { ASSIGN, UNIFY } from '../core/syntax.js';
import { makeBuiltinRef, tryCommaIn } from '../parser/expr.js';

const KEYWORD_IMPORTS = new Set(['future.keywords.not', 'future.keywords', 'rego.v2']);

// The dotted paths of the module's leading imports, read from the parser's tokens: the package
// ref first, then each `import <ref> [as <name>]`. A query has no package and imports nothing.
function importPaths(p) {
  const toks = p.tokens ?? [];
  if (toks[0]?.value !== 'package') return [];
  let i = 2; // `package` and its first segment
  while (toks[i]?.value === '.' || toks[i]?.value === '[') i += toks[i].value === '.' ? 2 : 3;
  const paths = [];
  while (toks[i]?.type === 'keyword' && toks[i].value === 'import') {
    i += 1;
    const parts = [];
    while (toks[i]?.type === 'ident' || toks[i]?.type === 'keyword') {
      parts.push(toks[i].value);
      i += 1;
      if (toks[i]?.value !== '.') break;
      i += 1;
    }
    if (parts.length > 0) paths.push(parts.join('.'));
    if (toks[i]?.value === 'as') i += 2;
  }
  return paths;
}

// Whether `not { … }` / `not (…)` is a body or a group in this module, rather than a negated
// set, object or parenthesised term: the module imports the keyword.
const notBodyEnabled = (p) => importPaths(p).some((path) => KEYWORD_IMPORTS.has(path));

// The `not` literal, its token already consumed by the parser core.
function parseNot(p, token) {
  const next = p.peek();
  if ((next.value === '{' || next.value === '(') && notBodyEnabled(p)) {
    const logicNot = syntaxOf('logic', 'not');
    if (logicNot !== undefined) {
      const node = logicNot(p, null, token);
      // An explicit body or a group is a scope of its own: a local it declares shadows the
      // body's, as the declarations stage reads a `group` literal's left body in a new scope.
      walk([node], (inner) => {
        if (inner.negated === true && (inner.explicitBody === true || inner.grouped === true)) inner.group = true;
      });
      return node;
    }
  }
  const left = tryCommaIn(p, p.parseTerm(0));
  let term = left;
  if (p.at('=') || p.at(':=')) {
    const op = p.next();
    term = {
      kind: 'Call',
      text: p.text(token),
      fn: makeBuiltinRef(op.value === ':=' ? ASSIGN : UNIFY),
      args: [left, p.parseTerm(0)],
      target: null,
      infix: op.value,
    };
  }
  return { kind: 'Expr', text: p.text(token), term, negated: true, with: [] };
}

// The envs under which the negated literal holds: the evaluation core's path for a negated
// literal (core/negation.js for an expression, L037-logic-ops for a negated group or body),
// with any `with` modifiers applied around it first.
const evalNot = (literal, env) => evalLiteral({ ...literal, negated: true, with: literal.with ?? [] }, env);

defineSyntax('literal', 'not', parseNot);
defineNode('Not', evalNot);
