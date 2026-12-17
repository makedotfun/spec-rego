// L021-not: Negation: `not expr`, undefined as true (DESIGN.md "Leaves"). The literal holds, once and binding
// nothing of its own, exactly when the expression has no solution under the bindings around it: a defined value
// other than `false` is a solution, and so is any binding of the expression's variables that makes it hold, while
// `false` and undefined are not. What OPA's compiler takes out of a negated expression before the negation runs
// (nested calls, the refs inside composites and among a ref's segments) is evaluated outside it instead, so an
// undefined or failing part there leaves the whole literal undefined rather than making it hold; in a module that
// imports the keyword (`future.keywords.not`, all of `future.keywords`, or `rego.v2`) all of it is evaluated
// inside, so an undefined part makes it hold. That lifting is the core's (core/negation.js); it answers a negated
// `Expr` in front of the core evaluator, whose own `not` would answer a negated call as never holding, and in
// front of this leaf's intercept below, so a negated `x in xs` is lifted like any other negated call. A negated literal of any other
// kind is answered here the same way, by the absence of a solution, and a negated `and`/`or` group or explicit
// body is L037-logic-ops', which stands in front of both, as a negated `x in xs` is L023-in's.
//
// A builtin's error inside the expression is the call's undefined, so the negation holds, unless strict, when it
// stops the query; an error in a part taken out is outside the negation, so not strict it leaves the literal
// undefined and strict it stops the query likewise. A conflict or `with` merge error inside stops the query
// either way. Safety (L031) reorders a body so the variables a negated expression reads are bound before it, and
// nothing it binds is an output of it, so a variable only bound inside is unsafe outside.
//
// Parsing: `not` reads one expression literal, a term with an optional `=` or `:=` (the assignment itself is
// refused later, as OPA refuses it: `cannot assign vars inside negated expression`), a `k, v in xs` included.
// `not { … }` and `not (…)` are an explicit body or a group only in a module that imports the keyword; those
// forms are handed to L037's `logic` entry for `not`, which reads the body, any `with` after it, and an
// `and`/`or` chain after that. Without the import a `{` is a set, object or comprehension term and a `(` a
// parenthesised term, negated as any other term. `not some …`, `not every …` and a second `not` are parse errors,
// as the term reader refuses those keywords.

import { evalLiteral, intercept } from '../core/eval.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';
import { ASSIGN, UNIFY } from '../core/syntax.js';
import { makeBuiltinRef, tryCommaIn } from '../parser/expr.js';

const KEYWORD_IMPORTS = new Set(['future.keywords.not', 'future.keywords', 'rego.v2']);

// Whether this module imports the keyword, read off the parser's tokens: the dotted path after each `import`.
function keywordImported(p) {
  const toks = p.tokens ?? [];
  for (let i = 0; i + 1 < toks.length; i++) {
    if (toks[i].type !== 'keyword' || toks[i].value !== 'import') continue;
    const parts = [toks[i + 1].value];
    for (let j = i + 2; toks[j]?.value === '.' && toks[j + 1] !== undefined; j += 2) parts.push(toks[j + 1].value);
    if (KEYWORD_IMPORTS.has(parts.join('.'))) return true;
  }
  return false;
}

function parseNot(p, token) {
  if ((p.at('{') || p.at('(')) && keywordImported(p)) {
    const logicNot = syntaxOf('logic', 'not');
    if (logicNot !== undefined) return logicNot(p, null, token);
  }
  let term = tryCommaIn(p, p.parseTerm(0));
  const op = p.accept('=') ?? p.accept(':=');
  if (op !== null) {
    const fn = makeBuiltinRef(op.value === ':=' ? ASSIGN : UNIFY);
    term = { kind: 'Call', text: p.text(token), fn, args: [term, p.parseTerm(0)], target: null, infix: op.value };
  }
  return { kind: 'Expr', text: p.text(token), term, negated: true, with: [] };
}

// The envs under which a negated literal that is not an expression holds: `env` once when the literal itself,
// unnegated, has no solution under it. An expression goes through evalLiteral, where the core's lifting answers
// it; answering it here directly would lose what OPA evaluates outside the negation.
function* evalNot(literal, env) {
  if (literal.kind === 'Expr') {
    yield* evalLiteral(literal, env);
    return;
  }
  const inner = evalLiteral({ ...literal, negated: false }, env)[Symbol.iterator]();
  const found = !inner.next().done;
  inner.return?.();
  if (!found) yield env;
}

defineSyntax('literal', 'not', parseNot);
defineNode('Not', evalNot);

// In front of the core evaluator, behind L037's negated groups and L023's negated membership (registered after
// this leaf, so asked first) and ahead of the core's lifting, which an `Expr` is handed on to.
intercept('literal', 'Not', (literal, env, next) => (literal.kind === 'Expr' ? next() : evalNot(literal, env)));
