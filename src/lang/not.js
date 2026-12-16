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
// A variable bound only inside a negation by a virtual ref — a ref into a document rules generate —
// is existential there: `not q[x]` holds exactly when `q` has no member, and `not data.test.r[x] + 1
// == 2` when no `x` makes the sum 2. A variable bound only inside a negation any other way — by a
// base ref's iteration, a call's output, a unification — is unsafe there, as OPA's safety judges it.
// What the compiler lifted out but reads an existential variable is therefore evaluated inside the
// negation again (splitLifts below), as OPA's capture of the variable in the negation's scope does;
// and where safety scheduled the negation's calls as body literals of their own, binding the
// variable in the body around it, the split is read back as the explicit body it is
// (not/capture.js). The safety stage also reads a negated expression's variables as owed by the body
// around it and refuses an existential one; the refusal is none of OPA's, whose safety binds the
// variable inside the negation. The review below answers that refusal by reading the negation as
// the explicit body it is — `not { q[x] }`, a scope of its own — and letting safety judge it again.
// A variable no reading binds still fails, with the original error.

import { walk } from '../core/ast-walk.js';
import { afterStages, onStageError } from '../core/compile.js';
import { CODES, RegoError } from '../core/errors.js';
import { evalLiteral, evaluate, intercept } from '../core/eval.js';
import { lifted } from '../core/negation-lift.js';
import { defineNode, defineSyntax, stageOf, syntaxOf } from '../core/registry.js';
import '../core/negation.js';
import { notBodyEnabled, parsePlainLiteral } from './logic-ops/parse.js';
import { restoreInside, splitLifts, virtualBoundVars, wrapExplicitBody } from './not/capture.js';
import { repairSplitNegations } from './not/repair.js';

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
  if (literal.liftedInside === true) {
    const all = new Map(lifts.map((lift) => [lift.name, lift.term]));
    const positive = { ...literal, term: restoreInside(term, all), negated: false };
    if (!hasSolution(positive, env)) yield env;
    return;
  }
  const { outside, inside } = splitLifts(lifts, env);
  const positive = { ...literal, term: restoreInside(term, inside), negated: false };
  for (const e of liftedEnvs(outside, env)) if (!hasSolution(positive, e)) yield withOutside(env, e);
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

// The negated expression literal `lit` read as the explicit body `not { … }` it is.
const wrapNegation = (lit) => wrapExplicitBody([{ ...lit, negated: false, with: [] }], lit.text, lit.with);

// The comprehension bodies standing in `term`, each read for a negation to rewrite.
function rewriteTerm(term, vars, tree) {
  if (term === null || typeof term !== 'object') return false;
  let changed = false;
  walk([term], (node) => {
    if (node.kind === 'ArrayCompr' || node.kind === 'SetCompr' || node.kind === 'ObjectCompr') {
      changed = rewriteBody(node.body, vars, tree) || changed;
    }
  });
  return changed;
}

function rewriteLiteral(lit, vars, tree) {
  let changed = false;
  if (lit.kind === 'Expr') {
    changed = rewriteTerm(lit.term, vars, tree) || changed;
  } else if (lit.kind === 'SomeIn') {
    if (lit.key) changed = rewriteTerm(lit.key, vars, tree) || changed;
    changed = rewriteTerm(lit.value, vars, tree) || changed;
    changed = rewriteTerm(lit.domain, vars, tree) || changed;
  } else if (lit.kind === 'Every') {
    changed = rewriteTerm(lit.domain, vars, tree) || changed;
    changed = rewriteBody(lit.body, vars, tree) || changed;
  } else if (lit.kind === 'And' || lit.kind === 'Or') {
    changed = rewriteBody(lit.left, vars, tree) || changed;
    changed = rewriteBody(lit.right, vars, tree) || changed;
  }
  for (const mod of lit.with ?? []) changed = rewriteTerm(mod.value, vars, tree) || changed;
  return changed;
}

// Whether every refused variable `lit` mentions is one its virtual refs bind: only those a
// negation captures. A refused variable bound any other way keeps safety's refusal.
function capturesRefused(lit, vars, tree) {
  const captured = virtualBoundVars(lit.term, tree);
  let hit = false;
  for (const name of vars) {
    if (!mentions(lit.term, new Set([name]))) continue;
    hit = true;
    if (!captured.has(name)) return false;
  }
  return hit;
}

function rewriteBody(body, vars, tree) {
  let changed = false;
  for (let i = 0; i < body.length; i += 1) {
    let lit = body[i];
    if (lit.kind === 'Expr' && lit.negated && capturesRefused(lit, vars, tree)) {
      lit = wrapNegation(lit);
      body[i] = lit;
      changed = true;
    }
    changed = rewriteLiteral(lit, vars, tree) || changed;
  }
  return changed;
}

function rewriteProgram(program, vars) {
  let changed = false;
  for (const mod of program.modules) {
    for (const first of mod.rules) {
      for (let rule = first; rule; rule = rule.else) {
        changed = rewriteBody(rule.body, vars, program.tree) || changed;
        const heads = [rule.ref, rule.key, rule.value, ...(rule.args ?? [])];
        for (const head of heads) if (head) changed = rewriteTerm(head, vars, program.tree) || changed;
      }
    }
  }
  changed = rewriteBody(program.query, vars, program.tree) || changed;
  return changed;
}

// Safety refuses a variable bound only inside a negation by a virtual ref; read the negation as
// its explicit body and let safety judge again. The original refusal stands when the second
// judging fails too.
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

// Safety schedules a negated expression's calls as body literals of their own, binding an
// existential variable in the body around the negation; read those splits back as the explicit
// bodies they are, then let safety judge the repaired program again.
afterStages((program) => {
  if (!repairSplitNegations(program)) return;
  const safety = stageOf('safety');
  if (safety) safety(program);
});
