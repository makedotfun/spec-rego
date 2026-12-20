// L021-not: Negation: `not expr`, undefined as true (DESIGN.md "Leaves"). The literal holds once,
// binding nothing, exactly when the expression after `not` has no solution under the bindings around
// it; an undefined expression therefore makes it hold. How the negated expression is evaluated
// (what is lifted out of it, and where) is the core's negation, registered by core/negation.js;
// this leaf reads the literal and hands a negated body or group to the logic leaf.
//
// In a module that imports the keyword (`future.keywords.not`, all of `future.keywords`, or
// `rego.v2`), `not { … }` negates the body in braces and `not (…)` the grouped literal, as OPA
// v1.23.0 reads them; the logic leaf registered that reading under the `logic` table's `not` key
// for this literal to hand over. Without the import, `{ … }` keeps its plain reading as a set or
// object term and `(…)` as a parenthesised term, each negated as any other expression.

import { evalLiteral } from '../core/eval.js';
import '../core/negation.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';
import { ASSIGN, UNIFY } from '../core/syntax.js';
import { makeBuiltinRef, tryCommaIn } from '../parser/expr.js';

const KEYWORD_IMPORTS = new Set(['future.keywords.not', 'future.keywords', 'rego.v2']);

/** The dotted import paths written in the parser's tokens: `future.keywords.not`, `rego.v2`, and the like. */
function importPaths(p) {
  const paths = [];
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
    if (parts.length > 0) paths.push(parts.join('.'));
  }
  return paths;
}

/** Whether `not { … }` / `not (…)` is a body or a group in this module, rather than a negated term. */
const bodyEnabled = (p) => importPaths(p).some((path) => KEYWORD_IMPORTS.has(path));

/**
 * The literal after `not`: a body or group handed to the logic leaf where the keyword is imported,
 * otherwise one plain expression literal, a term then `=` or `:=` and a second term, negated.
 */
function parseNot(p, token) {
  if ((p.at('{') || p.at('(')) && bodyEnabled(p)) {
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

/** The envs under which a negated literal holds: `env` itself, once, when its expression has no solution. */
function* evalNot(literal, env) {
  const solutions = evalLiteral({ ...literal, negated: false }, env)[Symbol.iterator]();
  const found = !solutions.next().done;
  solutions.return?.();
  if (!found) yield env;
}

defineSyntax('literal', 'not', parseNot);
defineNode('Not', evalNot);
