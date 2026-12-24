// L021-not: Negation: `not expr`, undefined as true. Its row is in DESIGN.md "Leaves".
//
// A plain `not` negates the one expression literal after it: a term, a call, a unification
// (`not x = 1`), a membership (`not k, v in xs`). `some`, `every` and a second `not` are no
// expression, so `not some x`, `not every x in xs { … }` and `not not x` are OPA's parse
// error (a keyword with a dot behind it is a name, so `not some.x` negates that ref). An
// assignment under a plain `not` parses and is the declarations stage's compile error
// (`cannot assign vars inside negated expression`), as in OPA.
//
// In a module that imports the keyword (`import future.keywords.not`, all of
// `import future.keywords`, or `import rego.v2`) the braces or parentheses right after
// `not` hold a body or a group instead of a term: `not { input.a; input.b }`,
// `not (input.a or input.b)`. That reading is the logic-ops leaf's (L037), which
// registers it under the `logic` table's `not` key for this literal to hand over to; the
// node it answers is a negated `And`/`Or` whose explicit side is a scope of its own, so
// declarations inside it shadow outer ones and nothing bound there escapes. Without the
// import the same text keeps its plain reading: `not {1, 2}` negates a set, `not (x)`
// a parenthesised term, and a query (which imports nothing) reads them that way too.
// `import future.keywords` also enables `and`/`or`, which the parser core records only
// for the narrower imports, so a `not` literal records them here before anything after
// it (or inside its body) is read.
//
// Evaluation is the core's: core/negation.js answers a negated `Expr` (what OPA lifts out
// of it evaluated outside, or all of it inside where the module imports the keyword),
// the membership leaf a negated `in`, and logic-ops a negated `And`/`Or`. The intercept
// below answers a negated `And`/`Or` the same way when logic-ops has not landed: an
// operand holds when its body has a solution, binds nothing outside itself, and a
// builtin's failure inside one leaves it undefined unless the query is strict. The `Not`
// node entry is what marks this leaf landed for the `with` leaves: a modified negated
// literal then runs through evalLiteral under its replacements instead of their
// fallback, so `not input.a with input as {}` and `not { input.a } with input as {}`
// negate under the replaced document.

import { CODES } from '../core/errors.js';
import { evalBody, evalLiteral, intercept } from '../core/eval.js';
import '../core/negation.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';
import { ASSIGN, UNIFY, tokenKey } from '../core/syntax.js';
import { makeBuiltinRef, tryCommaIn } from '../parser/expr.js';

// ---- what a module enables ----

/**
 * Whether the parser's tokens hold the import `path` (`future.keywords.not`, say) as
 * written: the `import` keyword, then the path's segments dotted together, and no
 * further segment behind it. The imports of a module stand before its rules in the
 * same token list; a query's tokens hold no import at all.
 */
function importsPath(p, path) {
  const toks = p.tokens ?? [];
  const wanted = ['import', ...path.split('.').flatMap((seg, i) => (i === 0 ? [seg] : ['.', seg]))];
  return toks.some((tok, i) => tok.type === 'keyword'
    && wanted.every((value, k) => toks[i + k]?.value === value)
    && toks[i + wanted.length]?.value !== '.');
}

/** Whether `not { … }` / `not (…)` is a body or a group in this module, rather than a negated set or term. */
const notBodyEnabled = (p) => importsPath(p, 'rego.v2')
  || importsPath(p, 'future.keywords.not')
  || importsPath(p, 'future.keywords');

/** `import future.keywords` enables `and` and `or` too; the parser core records only the narrower imports. */
function enableBareFuture(p) {
  if (!p.logic.has('and') || !p.logic.has('or')) {
    if (importsPath(p, 'future.keywords')) ['and', 'or'].forEach((word) => p.logic.add(word));
  }
}

// ---- parsing ----

/**
 * Mark every explicit-body or grouped wrapper under `node` as the scope it is. The
 * declarations stage reads that mark (`group`) to check the wrapper's body in a scope
 * of its own; without it a declaration inside `not { a := 1; … }` is read as one in the
 * body around it and refused when the name stands there too.
 */
function markScopes(node, seen = new Set()) {
  if (node === null || typeof node !== 'object' || seen.has(node)) return node;
  seen.add(node);
  if (node.kind === 'And' && (node.explicitBody === true || node.grouped === true)) node.group = true;
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) value.forEach((item) => markScopes(item, seen));
    else markScopes(value, seen);
  }
  return node;
}

const trueLiteral = (text) => ({
  kind: 'Expr',
  text,
  term: { kind: 'Scalar', value: true, text: 'true' },
  negated: false,
  with: [],
});

/**
 * The negated body or group at the `{` or `(` the parser stands on, read here when the
 * logic-ops leaf has not landed to read it: the same negated `And` wrapper it builds,
 * its explicit side the literals written. A group holds one literal (a chain of
 * `and`/`or` among them, where the module enables them); `some` and `every` belong in
 * braces, and a grouped `=` or `:=` is no terminated expression.
 */
function parseNotBody(p, token) {
  let body;
  let mark;
  if (p.at('{')) {
    p.next();
    if (p.at('}')) p.fail('found empty body');
    body = p.parseBody('}');
    mark = { explicitBody: true };
  } else {
    p.expect('(');
    if (p.at(')')) p.fail('unexpected ) token');
    const inner = p.peek();
    if (inner.type === 'keyword' && (inner.value === 'some' || inner.value === 'every')
      && tokenKey(inner) === inner.value) {
      p.fail(`unexpected ${inner.value} keyword`);
    }
    const literal = p.parseLiteral();
    p.expect(')');
    if (literal.kind === 'Expr' && literal.term.kind === 'Call'
      && (literal.term.infix === '=' || literal.term.infix === ':=')) {
      p.fail('non-terminated expression');
    }
    body = [literal];
    mark = { grouped: true };
  }
  return markScopes({
    kind: 'And',
    text: p.text(token),
    left: body,
    right: [trueLiteral(p.text(token))],
    explicitLeft: true,
    explicitRight: false,
    negated: true,
    with: [],
    ...mark,
  });
}

/** One plain expression literal negated: a term, then `=` or `:=` and a second term. */
function parsePlainNot(p, token) {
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

/**
 * The literal at the `not` token the parser core has just consumed. A body or group
 * after it, where the module enables one, is handed to the logic-ops leaf's `not`
 * entry (which also reads a trailing `with` and an `and`/`or` chain); anything else is
 * the plain negated expression, and a trailing `with` or chain is the parser core's.
 */
function parseNot(p, token) {
  enableBareFuture(p);
  const next = p.peek();
  if (next.type === 'keyword' && ['some', 'every', 'not'].includes(next.value)
    && tokenKey(next) === next.value) {
    p.fail(`unexpected ${next.value} keyword`);
  }
  if ((p.at('{') || p.at('(')) && notBodyEnabled(p)) {
    const logicNot = syntaxOf('logic', 'not');
    return markScopes(logicNot !== undefined ? logicNot(p, null, token) : parseNotBody(p, token));
  }
  return parsePlainNot(p, token);
}

defineSyntax('literal', 'not', parseNot);

// ---- evaluation ----

/**
 * Whether `body` has a solution under `env`, reading no further than the first one. A
 * builtin's failure inside it leaves the body undefined, as it leaves a call undefined,
 * and is set aside; strict, it stops the query.
 */
function holds(body, env) {
  const solutions = evalBody(body, env)[Symbol.iterator]();
  try {
    return !solutions.next().done;
  } catch (err) {
    if (env.ctx.strict || (err?.code !== CODES.evalType && err?.code !== CODES.evalBuiltin)) throw err;
    env.ctx.builtinErrors.push(err);
    return false;
  } finally {
    solutions.return?.();
  }
}

/** The environments under which an `And`/`Or` literal holds: `env` itself, once, when the operands say so. */
function evalLogic(node, env) {
  const ok = node.kind === 'And'
    ? holds(node.left, env) && holds(node.right, env)
    : holds(node.left, env) || holds(node.right, env);
  return ok === node.negated ? [] : [env];
}

// A negated body or group, when the logic-ops leaf has not landed to answer it (its
// intercept, registered after this one, is asked first when it has). Every other
// negated literal is left to the intercepts after this one: a negated `in`, then the
// core's negated expression.
intercept('literal', 'Not', (node, env, next) => (
  node.kind === 'And' || node.kind === 'Or' ? evalLogic(node, env) : next()
));

// The `Not` evaluator: a negated literal through evalLiteral, where the intercepts
// above and the core's decide it. Its presence is what the `with` leaves read to know
// negation has landed.
defineNode('Not', (literal, env) => evalLiteral(literal, env));
