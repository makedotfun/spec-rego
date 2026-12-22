// L021-not: Negation: `not expr`, undefined as true. Its row is in DESIGN.md "Leaves".
//
// A negated literal holds once, exactly when its expression has no solution under the bindings
// around it: a false value, an undefined ref and a call that is undefined inside the negation all
// make it hold, and nothing the expression binds is visible after it. What OPA's compiler takes
// out of a negated expression before the negation runs (nested calls, dynamic ref segments: its
// RewriteExprTerms and RewriteDynamicTerms) is evaluated outside the `not`, so an undefined part
// there leaves the whole literal undefined instead; that reading, and the different one for a
// module that imports the keyword (`future.keywords.not`, `future.keywords`, `rego.v2`), where
// everything is evaluated inside, lives in core/negation.js and core/negation-lift.js, which this
// module loads so the evaluator's `Not` interception is registered with the leaf. A builtin error
// inside the negation is the evaluator's strict switch, as anywhere else.
//
// Parsing: `not` reads one expression literal -- a term (a `k, v in xs` member term included),
// then `=` or `:=` and a second term -- and marks it negated; the parser core reads any `with`
// modifiers after it onto the literal, and a following `and`/`or` where those words are enabled.
// `not some`, `not every` and `not not` are no expression and fail as OPA's parse errors do. In a
// module that imports the keyword, `not { ... }` is a negated explicit body and `not ( ... )` a
// negated group: those forms are the logic leaf's (L037-logic-ops registers them under the
// `logic` table's `not` key for this literal to hand over), so they are handed over here; without
// the import, `{` and `(` after `not` keep their plain reading as a set, object or grouped term.

import { evalLiteral } from '../core/eval.js';
import '../core/negation.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';
import { ASSIGN, UNIFY } from '../core/syntax.js';
import { makeBuiltinRef, tryCommaIn } from '../parser/expr.js';

const NOT_IMPORTS = new Set(['rego.v2', 'future.keywords.not', 'future.keywords']);

// Whether this module imports the keyword, read off the parser's tokens: an `import` of
// `future.keywords.not`, of all of `future.keywords`, or of `rego.v2`.
function notImported(p) {
  const toks = p.tokens ?? [];
  for (let i = 0; i < toks.length; i++) {
    if (toks[i].type !== 'keyword' || toks[i].value !== 'import') continue;
    const parts = [];
    let j = i + 1;
    while (j < toks.length && (toks[j].type === 'ident' || toks[j].type === 'keyword')) {
      parts.push(toks[j].value);
      if (toks[j + 1]?.value !== '.') break;
      j += 2;
    }
    if (NOT_IMPORTS.has(parts.join('.'))) return true;
  }
  return false;
}

// The `not` entry of the literal table. `token` is the `not` token, already consumed; the parser
// stands on the expression, body or group being negated.
function parseNot(p, token) {
  if ((p.at('{') || p.at('(')) && notImported(p)) {
    const logicNot = syntaxOf('logic', 'not');
    if (logicNot !== undefined) return logicNot(p, null, token);
  }
  const start = p.peek();
  if (start.type === 'keyword' && (start.value === 'some' || start.value === 'every' || start.value === 'not')) {
    p.fail(`unexpected ${start.value} keyword`);
  }
  let term = tryCommaIn(p, p.parseTerm(0));
  if (p.at('=') || p.at(':=')) {
    const op = p.next();
    term = {
      kind: 'Call',
      text: p.text(token),
      fn: makeBuiltinRef(op.value === ':=' ? ASSIGN : UNIFY),
      args: [term, p.parseTerm(0)],
      target: null,
      infix: op.value,
    };
  }
  return { kind: 'Expr', text: p.text(token), term, negated: true, with: [] };
}

defineSyntax('literal', 'not', parseNot);

// The `Not` node entry: a negated literal's envs, which evalLiteral reaches through the `Not`
// interception core/negation.js registers (a negated `And`/`Or` group is the logic leaf's).
defineNode('Not', (literal, env) => evalLiteral({ ...literal, negated: true }, env));
