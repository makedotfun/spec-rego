// L021-not: Negation: `not expr`, undefined as true (DESIGN.md "Leaves").
//
// A negated literal holds once, exactly when its expression has no solution under the bindings
// around it, and binds nothing of its own: a variable bound inside the negation is not visible
// after it, while the variables of its refs are bound outside first, as OPA's compiler lifts
// them (core/negation.js, which this leaf loads so the reading stands on its own). In a module
// that imports the keyword (`future.keywords.not`, all of `future.keywords`, or `rego.v2`) the
// whole expression is evaluated inside the negation instead, so an undefined part makes it hold,
// and `not { … }` / `not (…)` read as a negated body or group: that form is handed to the
// `logic` table's `not` entry, which the logic leaf registers for exactly this hand-over.
// Without the import, `not {1, 2}` is the negation of a set term and `not (expr)` of a
// parenthesised term, as OPA reads them.

import '../core/negation.js';
import { evalLiteral } from '../core/eval.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';
import { ASSIGN, UNIFY } from '../core/syntax.js';
import { makeBuiltinRef, tryCommaIn } from '../parser/expr.js';

/** Whether this module imports the `not` keyword, so a body or group may follow `not`. */
function bodyEnabled(p) {
  const toks = p.tokens ?? [];
  const word = (i) => (toks[i]?.type === 'ident' || toks[i]?.type === 'keyword' ? toks[i].value : null);
  for (let i = 0; i < toks.length; i++) {
    if (word(i) !== 'import') continue;
    const path = [word(i + 1)];
    for (let j = i + 2; toks[j]?.value === '.' && word(j + 1) !== null; j += 2) path.push(word(j + 1));
    const joined = path.join('.');
    if (joined === 'rego.v2' || joined === 'future.keywords' || joined === 'future.keywords.not') return true;
  }
  return false;
}

/** The literal after `not`: a body or group where the keyword is imported, else one expression. */
function parseNot(p, token) {
  if ((p.at('{') || p.at('(')) && bodyEnabled(p)) {
    const logicNot = syntaxOf('logic', 'not');
    if (logicNot !== undefined) return logicNot(p, null, token);
  }
  let term = tryCommaIn(p, p.parseTerm(0));
  if (p.at('=') || p.at(':=')) {
    const op = p.next();
    const name = op.value === ':=' ? ASSIGN : UNIFY;
    term = { kind: 'Call', text: p.text(token), fn: makeBuiltinRef(name), args: [term, p.parseTerm(0)], target: null, infix: op.value };
  }
  return { kind: 'Expr', text: p.text(token), term, negated: true, with: [] };
}

/** A `Not` node evaluated as a literal: it holds once when its inner literal has no solution. */
function* evalNot(node, env) {
  const inner = { ...node, kind: node.term === undefined ? 'And' : 'Expr', negated: false, with: node.with ?? [] };
  const solutions = evalLiteral(inner, env)[Symbol.iterator]();
  const found = !solutions.next().done;
  solutions.return?.();
  if (!found) yield env;
}

defineSyntax('literal', 'not', parseNot);
defineNode('Not', evalNot);
