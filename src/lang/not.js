// L021-not: Negation: `not expr`, undefined as true (DESIGN.md "Leaves"). A negated literal holds once, with the
// environment around it unchanged, exactly when the expression it negates has no solution under those bindings: a
// false or an undefined expression makes it hold, and nothing the expression would bind escapes it. A builtin error
// inside the expression leaves it undefined, so the negation holds, unless the query is strict, when the error
// stops the query; a conflict error inside it stops the query either way.
//
// The parser core hands this leaf the `not` token. A plain `not expr` is read here as the core reads an expression
// literal (a term, then `=` or `:=` and a second term), with `negated` set. A `not { … }` or a `not (…)` is the
// explicit-body and grouped forms of L037-logic-ops, registered under the `logic` table's `not` key for this
// literal to hand over; it reads them in a module that enables them (`import rego.v2`, `import future.keywords.not`
// or `import future.keywords`) and a negated set, object or parenthesised term elsewhere. A parenthesised term
// indexed or called, `not ([1, 2])[0]`, keeps its plain reading.
//
// What OPA's compiler takes out of a negated expression before the negation runs (its RewriteExprTerms and
// RewriteDynamicTerms stages) is core/negation.js, imported here so its reading stands in front of this leaf's
// evaluator for a negated expression, as it does for the leaves whose constructs hold negations. A negated
// `and`/`or` is L037's; the evaluator here answers any other negated literal.

import { walk } from '../core/ast-walk.js';
import { onStageError } from '../core/compile.js';
import { CODES } from '../core/errors.js';
import { evalLiteral, intercept } from '../core/eval.js';
import '../core/negation.js';
import { defineNode, defineSyntax, stageOf, syntaxOf } from '../core/registry.js';
import { ASSIGN, UNIFY } from '../core/syntax.js';
import { makeBuiltinRef, tryCommaIn } from '../parser/expr.js';

// The index of the token closing the bracket at `open`, or -1 when none does. Only the opening bracket's own
// pair is counted: in a token stream the parser accepts, every other pair inside is balanced on its own.
function matching(p, open) {
  const opened = p.tokens[open].value;
  const closed = { '(': ')', '[': ']', '{': '}' }[opened];
  let depth = 0;
  for (let i = open; i < p.tokens.length; i += 1) {
    if (p.tokens[i].value === opened) depth += 1;
    else if (p.tokens[i].value === closed) {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

// Whether the bracketed term at the parser's place is indexed or called right after its closing bracket, as in
// `([1, 2])[0]`: a plain term then, never a grouped body.
function suffixed(p) {
  const open = p.pos;
  const close = matching(p, open);
  if (close === -1) return false;
  const after = p.tokens[close + 1];
  return after !== undefined && after.start === p.tokens[close].end
    && (after.value === '.' || after.value === '[' || after.value === '(');
}

// One plain expression literal, as the parser core reads one, with `not` before it.
function parsePlainNot(p, token) {
  const first = tryCommaIn(p, p.parseTerm(0));
  const infix = p.at(':=') ? ':=' : (p.at('=') ? '=' : null);
  if (infix === null) return { kind: 'Expr', text: p.text(token), term: first, negated: true, with: [] };
  p.next();
  const fn = makeBuiltinRef(infix === ':=' ? ASSIGN : UNIFY);
  const term = { kind: 'Call', text: p.text(token), fn, args: [first, p.parseTerm(0)], target: null, infix };
  return { kind: 'Expr', text: p.text(token), term, negated: true, with: [] };
}

function parseNot(p, token) {
  if (p.at('(') || p.at('{')) {
    const logicNot = syntaxOf('logic', 'not');
    if (logicNot !== undefined && !suffixed(p)) return logicNot(p, null, token);
  }
  return parsePlainNot(p, token);
}

defineSyntax('literal', 'not', parseNot);

// Whether the literal `inner` has a solution under `env`, reading no further than the first one. A builtin's
// failure inside it leaves it undefined, as it leaves a call undefined; strict, it stops the query.
function hasSolution(inner, env) {
  try {
    for (const _solution of evalLiteral(inner, env)) return true;
    return false;
  } catch (err) {
    if (env.ctx.strict || (err?.code !== CODES.evalType && err?.code !== CODES.evalBuiltin)) throw err;
    env.ctx.builtinErrors.push(err);
    return false;
  }
}

/** The envs under which the negated literal `literal` holds: `env` itself, once, when its expression has none. */
function* evalNot(literal, env) {
  if (!hasSolution({ ...literal, negated: false }, env)) yield env;
}

defineNode('Not', evalNot);

// A negated expression is core/negation.js's, which evaluates what OPA takes out of it outside the negation; a
// negated `and`/`or` is L037's, asked before this. Any other negated literal is answered here.
intercept('literal', 'Not', (literal, env, next) => (literal.kind === 'Expr' ? next() : evalNot(literal, env)));

// An explicit body is a scope of its own, so a declaration in `not { some x; … }` shadows an outer `x` rather
// than declaring it again. The declarations stage reads that scope off a node's `group` mark, which the
// explicit-body and grouped nodes of L037-logic-ops do not carry, and a marked node has only its left side
// checked, in a scope of its own. When that stage refuses a program, the explicit nodes are marked and the
// stage is asked again; an explicit right side, which the mark leaves unchecked, is then checked in the left
// side's place, one node at a time. A refusal that stands through either asking is the program's own.
onStageError((stage, error, program) => {
  if (stage !== 'declarations' || error?.code !== CODES.compile) return false;
  const explicit = [];
  walk([...program.modules, ...program.query], (node) => {
    if ((node.kind === 'And' || node.kind === 'Or')
      && (node.explicitLeft === true || node.explicitRight === true)) explicit.push(node);
    return true;
  });
  if (explicit.length === 0) return false;
  for (const node of explicit) node.group = true;
  const check = () => {
    try {
      stageOf('declarations')(program);
      return true;
    } catch {
      return false;
    }
  };
  if (!check()) return false;
  const truth = { kind: 'Expr', term: { kind: 'Scalar', value: true, text: 'true' }, negated: false, with: [], text: 'true' };
  for (const node of explicit) {
    if (node.explicitRight !== true) continue;
    const { left, right } = node;
    node.left = right;
    node.right = [truth];
    const ok = check();
    node.left = left;
    node.right = right;
    if (!ok) return false;
  }
  return true;
});
