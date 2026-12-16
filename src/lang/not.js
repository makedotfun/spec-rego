// L021-not: Negation: `not expr`, undefined as true (DESIGN.md "Leaves"). A negated expression holds once,
// exactly when the expression has no solution under the bindings around it. What OPA's compiler takes out of
// the expression before the negation runs is evaluated outside it (core/negation-lift.js), binding the
// variables of its refs there; in a module that imports the keyword all of it is evaluated inside instead,
// so an undefined part makes the negation hold. A builtin's failure inside the negation leaves the
// expression undefined, so the negation holds; a failure in what was taken out leaves that evaluation
// undefined, so the negation does not. Strict, either failure stops the query.
//
// `not { … }` and `not (…)` are L037-logic-ops' explicit bodies and groups, handed over where the module
// enables them; a plain `not` reads one expression literal, as the parser core does.
//
// A variable bound only inside a negation — by a ref's iteration, a call's output — is existential there:
// `not q[x]` holds exactly when `q` has no member. The safety stage reads a negated expression's variables
// as owed by the body around it and refuses such a variable; the refusal is none of OPA's, whose safety
// binds the variable inside the negation. The review below answers that refusal by reading the negation as
// the explicit body it is — `not { q[x] }`, a scope of its own — and letting safety judge it again. A
// variable no reading binds still fails, with the original error.

import { walk } from '../core/ast-walk.js';
import { onStageError } from '../core/compile.js';
import { CODES, RegoError } from '../core/errors.js';
import { evalLiteral, evaluate, intercept } from '../core/eval.js';
import { lifted } from '../core/negation-lift.js';
import { defineNode, defineSyntax, stageOf, syntaxOf } from '../core/registry.js';
import '../core/negation.js';
import { notBodyEnabled, parsePlainLiteral } from './logic-ops/parse.js';

// The `not` literal: an explicit body or group handed to L037 where the module enables one, else one
// plain expression literal negated.
function parseNot(p, token) {
  if ((p.at('{') || p.at('(')) && notBodyEnabled(p)) {
    return syntaxOf('logic', 'not')(p, null, token);
  }
  const node = parsePlainLiteral(p, token);
  return { ...node, negated: true, text: p.text(token) };
}

defineSyntax('literal', 'not', parseNot);

// ---- evaluation ----

const isBuiltinError = (err) => err instanceof RegoError
  && (err.code === CODES.evalType || err.code === CODES.evalBuiltin);

const liftedCache = new WeakMap();

// The negated expression of `literal` as OPA evaluates it, kept by its term.
function liftedOf(literal) {
  let got = liftedCache.get(literal.term);
  if (got === undefined) {
    got = lifted(literal.term, literal.inQuery === true);
    liftedCache.set(literal.term, got);
  }
  return got;
}

// The envs of the terms taken out, each bound to its variable, in order. A builtin's failure in one ends
// that evaluation: what was taken out is undefined, and the negation does not hold on it.
function* liftedEnvs(lifts, env, i = 0) {
  if (i === lifts.length) {
    yield env;
    return;
  }
  try {
    for (const [value, e] of evaluate(lifts[i].term, env)) {
      yield* liftedEnvs(lifts, e.bind(lifts[i].name, value), i + 1);
    }
  } catch (err) {
    if (!isBuiltinError(err) || env.ctx.strict) throw err;
    env.ctx.builtinErrors.push(err);
  }
}

// Whether `literal` has a solution under `env`, reading no further than the first one. A builtin's
// failure leaves it without one.
function hasSolution(literal, env) {
  const solutions = evalLiteral(literal, env)[Symbol.iterator]();
  try {
    return !solutions.next().done;
  } catch (err) {
    if (!isBuiltinError(err) || env.ctx.strict) throw err;
    env.ctx.builtinErrors.push(err);
    return false;
  } finally {
    solutions.return?.();
  }
}

// `env` with what the evaluation `outside` of the terms taken out bound there, as OPA binds them in the
// body around the negation; the names given to the terms themselves are no part of it.
function withOutside(env, outside) {
  const carried = outside.names().filter(
    (name) => !name.startsWith('$not') && env.lookup(name) === undefined,
  );
  return carried.reduce((e, name) => e.bind(name, outside.lookup(name)), env);
}

/** The envs under which the negated expression literal `literal` holds. */
function* evalNotExpr(literal, env) {
  const { term, lifts } = liftedOf(literal);
  const positive = { ...literal, term, negated: false };
  if (literal.liftedInside === true) {
    for (const e of liftedEnvs(lifts, env)) if (hasSolution(positive, e)) return;
    yield env;
    return;
  }
  for (const e of liftedEnvs(lifts, env)) if (!hasSolution(positive, e)) yield withOutside(env, e);
}

defineNode('Not', evalNotExpr);

intercept('literal', 'Not', function* notLiteral(literal, env, next) {
  if (literal.kind === 'Expr') {
    yield* evalNotExpr(literal, env);
    return;
  }
  if (literal.kind === 'And' || literal.kind === 'Or') {
    yield* next();
    return;
  }
  try {
    yield* next();
  } catch (err) {
    if (!isBuiltinError(err) || env.ctx.strict) throw err;
    env.ctx.builtinErrors.push(err);
    yield env;
  }
});

// ---- existential variables in a negation ----

// The variables `error` reports unsafe, or null when it reports anything else.
function unsafeVars(error) {
  if (!(error instanceof RegoError)) return null;
  const vars = new Set();
  for (const e of error.errors) {
    if (e.code !== CODES.unsafeVar) return null;
    const m = /^var (.+) is unsafe/.exec(e.message);
    if (m === null) return null;
    vars.add(m[1]);
  }
  return vars.size > 0 ? vars : null;
}

// Whether `term` mentions any of `vars`.
function mentions(term, vars) {
  let found = false;
  walk([term], (node) => {
    if (node.kind === 'Var' && vars.has(node.name)) found = true;
    return !found;
  });
  return found;
}

const trueLiteral = (text) => ({
  kind: 'Expr',
  text,
  term: { kind: 'Scalar', value: true, text: 'true' },
  negated: false,
  with: [],
});

// The negated expression literal `lit` read as the explicit body `not { … }` it is.
const wrapNegation = (lit) => ({
  kind: 'And',
  text: lit.text,
  left: [{ ...lit, negated: false, with: [] }],
  right: [trueLiteral(lit.text)],
  explicitLeft: true,
  explicitRight: false,
  explicitBody: true,
  negated: true,
  with: lit.with,
});

// The comprehension bodies standing in `term`, each read for a negation to rewrite.
function rewriteTerm(term, vars) {
  if (term === null || typeof term !== 'object') return false;
  let changed = false;
  walk([term], (node) => {
    if (node.kind === 'ArrayCompr' || node.kind === 'SetCompr' || node.kind === 'ObjectCompr') {
      changed = rewriteBody(node.body, vars) || changed;
    }
  });
  return changed;
}

function rewriteLiteral(lit, vars) {
  let changed = false;
  if (lit.kind === 'Expr') {
    changed = rewriteTerm(lit.term, vars) || changed;
  } else if (lit.kind === 'SomeIn') {
    if (lit.key) changed = rewriteTerm(lit.key, vars) || changed;
    changed = rewriteTerm(lit.value, vars) || changed;
    changed = rewriteTerm(lit.domain, vars) || changed;
  } else if (lit.kind === 'Every') {
    changed = rewriteTerm(lit.domain, vars) || changed;
    changed = rewriteBody(lit.body, vars) || changed;
  } else if (lit.kind === 'And' || lit.kind === 'Or') {
    changed = rewriteBody(lit.left, vars) || changed;
    changed = rewriteBody(lit.right, vars) || changed;
  }
  for (const mod of lit.with ?? []) changed = rewriteTerm(mod.value, vars) || changed;
  return changed;
}

function rewriteBody(body, vars) {
  let changed = false;
  for (let i = 0; i < body.length; i += 1) {
    let lit = body[i];
    if (lit.kind === 'Expr' && lit.negated && mentions(lit.term, vars)) {
      lit = wrapNegation(lit);
      body[i] = lit;
      changed = true;
    }
    changed = rewriteLiteral(lit, vars) || changed;
  }
  return changed;
}

function rewriteProgram(program, vars) {
  let changed = false;
  for (const mod of program.modules) {
    for (const first of mod.rules) {
      for (let rule = first; rule; rule = rule.else) {
        changed = rewriteBody(rule.body, vars) || changed;
        const heads = [rule.ref, rule.key, rule.value, ...(rule.args ?? [])];
        for (const head of heads) if (head) changed = rewriteTerm(head, vars) || changed;
      }
    }
  }
  changed = rewriteBody(program.query, vars) || changed;
  return changed;
}

// Safety refuses a variable bound only inside a negation; read the negation as its explicit body and
// let safety judge again. The original refusal stands when the second judging fails too.
onStageError((name, error, program) => {
  if (name !== 'safety') return false;
  const vars = unsafeVars(error);
  if (vars === null) return false;
  if (!rewriteProgram(program, vars)) return false;
  try {
    stageOf('safety')(program);
    return true;
  } catch {
    return false;
  }
});
