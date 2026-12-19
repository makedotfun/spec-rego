// L021-not: Negation: `not expr`, undefined as true (DESIGN.md "Leaves"). The literal holds
// once, binding nothing of its own, exactly when the expression after `not` has no solution
// under the bindings around it: a false or undefined expression makes it hold, a holding one
// makes it fail. What OPA's compiler takes out of the expression first (the terms of its
// refs, evaluated outside) is core/negation.js's, which stands in front of the core's
// negation for every leaf whose constructs hold negations; importing it here makes this
// leaf's own literal answer that way too.
//
// The expression is read as one plain expression literal: a term (a comma `in` included),
// then `=` or `:=` and a second term. `not { … }` and `not (…)` are a negated explicit body
// or group only where the module enables them (`import future.keywords.not`,
// `import future.keywords` or `import rego.v2`); those are handed to the `logic` table's
// `not` entry (L037-logic-ops), which reads and answers them. Without the import, `{ … }`
// is a set or object term and `(…)` a parenthesised term, as in OPA v1.

import '../core/negation.js';
import { evalLiteral } from '../core/eval.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';
import { ASSIGN, UNIFY } from '../core/syntax.js';
import { makeBuiltinRef, tryCommaIn } from '../parser/expr.js';

// Whether this module enables a negated body or group: the dotted import paths written in
// its tokens name `future.keywords.not`, `future.keywords` or `rego.v2`. A query has no
// imports, so `not { … }` there keeps its v1 reading.
function bodyEnabled(p) {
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
    const path = parts.join('.');
    if (path === 'future.keywords.not' || path === 'future.keywords' || path === 'rego.v2') return true;
  }
  return false;
}

// The `not` entry of the literal table. `token` is the `not` token, already consumed.
function parseNot(p, token) {
  if ((p.at('{') || p.at('(')) && bodyEnabled(p)) {
    const logicNot = syntaxOf('logic', 'not');
    if (logicNot !== undefined) return logicNot(p, null, token);
  }
  let term = tryCommaIn(p, p.parseTerm(0));
  if (p.at('=') || p.at(':=')) {
    const op = p.next();
    const fnName = op.value === ':=' ? ASSIGN : UNIFY;
    term = {
      kind: 'Call', text: p.text(token), fn: makeBuiltinRef(fnName),
      args: [term, p.parseTerm(0)], target: null, infix: op.value,
    };
  }
  return { kind: 'Expr', text: p.text(token), term, negated: true, with: [] };
}

defineSyntax('literal', 'not', parseNot);

// The envs under which a negated literal holds: `env` itself, once, when the literal
// without its negation has no solution under it. (core/negation.js's intercept answers
// expression literals in front of this, with OPA's lifted terms; this is the plain reading
// for any other negated literal kind.)
function* evalNot(literal, env) {
  const inner = { ...literal, negated: false };
  const solutions = evalLiteral(inner, env)[Symbol.iterator]();
  const found = !solutions.next().done;
  solutions.return?.();
  if (!found) yield env;
  
}

defineNode('Not', evalNot);
