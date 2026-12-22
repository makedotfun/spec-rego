// L021-not: Negation, `not expr` (DESIGN.md "Leaves"). The literal holds, once and binding nothing of its
// own, exactly when the expression under it has no solution under the bindings around it: undefined and
// `false` both make it hold, any holding value makes it fail. What OPA lifts out of the expression is
// evaluated outside the negation (core/negation.js, which stands in front of this leaf's evaluator for a
// plain expression); in a module importing the keyword (`future.keywords.not`, `future.keywords`, `rego.v2`)
// all of it is evaluated inside instead. In such a module `not { … }` is a negated explicit body and
// `not (…)` a negated group, which the logic leaf reads through its `logic` table entry; without the import
// the braces and parentheses keep their term reading, a negated set or parenthesised term.

import { evalLiteral } from '../core/eval.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';
import { ASSIGN, UNIFY } from '../core/syntax.js';
import { makeBuiltinRef, tryCommaIn } from '../parser/expr.js';

// Whether `not { … }` / `not (…)` is a body or a group in this module, rather than a negated term: the
// module imports `rego.v2`, `future.keywords` or `future.keywords.not` (an `and`/`or`-only import does not).
function bodyEnabled(p) {
  const toks = p.tokens ?? [];
  for (let i = 0; i + 3 < toks.length; i++) {
    if (toks[i].value !== 'import' || toks[i + 2].value !== '.') continue;
    const [head, tail, after, word] = [toks[i + 1].value, toks[i + 3].value, toks[i + 4]?.value, toks[i + 5]?.value];
    if (head === 'rego' && tail === 'v2') return true;
    if (head === 'future' && tail === 'keywords' && !(after === '.' && (word === 'and' || word === 'or'))) {
      return true;
    }
  }
  return false;
}

// The negated literal after its `not` token: an explicit body or group handed to the logic leaf where the
// module enables one, else the expression literal the parser core reads, negated.
function parseNot(p, token) {
  if ((p.at('{') || p.at('(')) && bodyEnabled(p)) {
    const logicNot = syntaxOf('logic', 'not');
    if (logicNot !== undefined) return logicNot(p, null, token);
  }
  let term = tryCommaIn(p, p.parseTerm(0));
  if (p.at('=') || p.at(':=')) {
    const op = p.next();
    const right = p.parseTerm(0);
    const fnName = op.value === ':=' ? ASSIGN : UNIFY;
    term = {
      kind: 'Call', text: p.text(token), fn: makeBuiltinRef(fnName), args: [term, right], target: null,
      infix: op.value,
    };
  }
  return { kind: 'Expr', text: p.text(token), term, negated: true, with: [] };
}

// The envs under which a negated literal holds: the environment around it, once, when the literal under
// the negation has no solution there. Nothing it binds is visible outside it.
function* evalNot(literal, env) {
  const inner = { ...literal, negated: false };
  const solutions = evalLiteral(inner, env)[Symbol.iterator]();
  const found = !solutions.next().done;
  solutions.return?.();
  if (!found) yield env;
}

defineSyntax('literal', 'not', parseNot);
defineNode('Not', evalNot);
