// L005-eval: The evaluation core: scalars, variables, refs into input, base data and rules, calls with their output
// argument, builtin errors strict and not, plain expressions. Its row is in DESIGN.md "Leaves".
//
// A term's evaluator yields [value, env] pairs, lazily; undefined is no pair. A `Call` checks the `special` table
// first (eq, assign, member: they take the call itself and yield envs, whose value is `true`); else it evaluates
// its arguments left to right (`evalArgs`) and dispatches on the call's `target`: a builtin of the `builtin` table
// (one argument more than the catalogue's arity makes the last an output, matched against the result, and the call's
// value is `true`), or a function of the tree (the `function` rule entry, its output matched alike). A builtin's
// error is set aside in `ctx.builtinErrors` and the call is undefined; strict mode throws the first one set aside
// after the query (L001). Any other error stops the query at once.

import { evaluate, match } from '../core/eval.js';
import { CODES, InternalError, RegoError } from '../core/errors.js';
import { catalogueEntry } from '../core/catalogue.js';
import { builtinOf, defineMatch, defineNode, ruleOf, specialOf } from '../core/registry.js';
import { equal, holds } from '../core/value.js';
import { childKey, treeNodeAt } from '../compiler/modules.js';
import { evalDataRef, evalInputRef, storeLookup, walkValue } from './refs.js';

/** Scalar: its value, once. */
function* evalScalar(term, env) {
  yield [term.value, env];
}

/** Var: its binding, or nothing when it is unbound. */
function* evalVar(term, env) {
  const v = env.lookup(term.name);
  if (v !== undefined) yield [v, env];
}

/** The dotted name of a call's fn ref, or null when it is not a plain ref. */
function dottedName(fn) {
  if (fn.kind === 'Var') return fn.name;
  if (fn.kind !== 'Ref') return null;
  const parts = [fn.head.name];
  for (const seg of fn.path) {
    if (seg.kind !== 'Scalar' || typeof seg.value !== 'string') return null;
    parts.push(seg.value);
  }
  return parts.join('.');
}

/** Whether a thrown RegoError is a builtin's error (set aside, not fatal). */
function isBuiltinError(err) {
  return err instanceof RegoError && (err.code === CODES.evalType || err.code === CODES.evalBuiltin);
}

/** The [value, env] pairs of a builtin call: `fn(values, bctx)` once per tuple, its result the call's value. */
function* callBuiltin(name, impl, values, env) {
  const ctx = env.ctx;
  let result;
  try {
    result = impl.fn(values, { name, ctx });
  } catch (err) {
    if (isBuiltinError(err)) {
      ctx.builtinErrors.push(err);
      return;
    }
    throw err;
  }
  if (result !== undefined) yield [result, env];
}

/** The values of a function call: the `function` rule entry's values on the argument values `values`. */
function* callFunctionValues(target, values, env) {
  const node = treeNodeAt(env.ctx.program.tree, target.path);
  if (node === undefined || node.rules === null) throw new InternalError('call of a function with no rule set');
  const ruleFn = ruleOf('function');
  if (ruleFn === undefined) throw new InternalError('no function rule evaluator');
  yield* ruleFn(node.rules, values, env);
}

/** The arity of the function rule set at `path` (its first rule's argument count), or undefined. */
function functionArity(path, env) {
  const node = treeNodeAt(env.ctx.program.tree, path);
  if (node === undefined || node.rules === null) return undefined;
  const first = node.rules.rules[0] || node.rules.default;
  if (first === undefined || first === null) return undefined;
  return first.args === null ? 0 : first.args.length;
}

/** The [value, env] pairs of a builtin call: a relation yields its values, a plain builtin its one value. */
function* builtinCallValues(name, impl, values, env) {
  if (impl.relation !== undefined) {
    for (const v of impl.relation(values, { name, ctx: env.ctx })) yield [v, env];
    return;
  }
  yield* callBuiltin(name, impl, values, env);
}

/** The [value, env] pairs of a call's result matched against its output argument, or the bare values. */
function* callOutput(term, target, values, e1, hasOutput) {
  if (target.kind === 'builtin') {
    const impl = builtinOf(target.name);
    if (impl === undefined) throw new InternalError(`no builtin ${target.name}`);
    const outputArg = term.args[term.args.length - 1];
    for (const [v, e2] of builtinCallValues(target.name, impl, values, e1)) {
      if (hasOutput) {
        for (const e3 of match(outputArg, v, e2)) yield [true, e3];
      } else {
        yield [v, e2];
      }
    }
    return;
  }
  if (target.kind === 'function') {
    const outputArg = term.args[term.args.length - 1];
    for (const v of callFunctionValues(target, values, e1)) {
      if (hasOutput) {
        for (const e3 of match(outputArg, v, e1)) yield [true, e3];
      } else {
        yield [v, e1];
      }
    }
    return;
  }
  throw new InternalError('call with an unknown target kind');
}

function* evalCall(term, env) {
  const name = dottedName(term.fn);
  if (name !== null) {
    const special = specialOf(name);
    if (special !== undefined) {
      for (const e of special(term, env)) yield [true, e];
      return;
    }
  }
  const target = term.target;
  if (target === null || target === undefined) throw new InternalError('call with no target');
  // An output argument is one argument more than the target's arity: it is matched against the result, not
  // evaluated as an input (an unbound output variable has no values to evaluate).
  let arity;
  if (target.kind === 'builtin') {
    const entry = catalogueEntry(target.name);
    arity = entry === undefined ? undefined : entry.arity;
  } else if (target.kind === 'function') {
    arity = functionArity(target.path, env);
  }
  const hasOutput = arity !== undefined && term.args.length === arity + 1;
  const inputArgs = hasOutput ? term.args.slice(0, arity) : term.args;
  for (const [values, e1] of evalArgs(inputArgs, env)) {
    yield* callOutput(term, target, values, e1, hasOutput);
  }
}

/** Ref: into `data`, into `input`, or into a local variable's value (or any other term's value). */
function* evalRef(term, env) {
  const { head, path } = term;
  if (head.kind === 'Var') {
    if (head.name === 'data') {
      yield* evalDataRef(path, env);
      return;
    }
    if (head.name === 'input') {
      yield* evalInputRef(path, env);
      return;
    }
    const v = env.lookup(head.name);
    if (v === undefined) return;
    yield* walkValue(path, v, env);
    return;
  }
  for (const [v, e] of evaluate(head, env)) yield* walkValue(path, v, e);
}

/** Expr: each value of its term that holds (every value but `false`). */
function* evalExpr(literal, env) {
  for (const [v, e] of evaluate(literal.term, env)) if (holds(v)) yield e;
}

/** Var match: the envs under which the variable equals `value` (bind it, or compare when bound). */
function* matchVar(term, value, env) {
  const bound = env.lookup(term.name);
  if (bound === undefined) yield env.bind(term.name, value);
  else if (equal(bound, value)) yield env;
}

defineNode('Scalar', evalScalar);
defineNode('Var', evalVar);
defineNode('Ref', evalRef);
defineNode('Call', evalCall);
defineNode('Expr', evalExpr);
defineMatch('Var', matchVar);

// evalArgs(terms, env): every [values, env] of the argument terms, left to right.
export function* evalArgs(terms, env) {
  if (terms.length === 0) {
    yield [[], env];
    return;
  }
  const [first, ...rest] = terms;
  for (const [v, e1] of evaluate(first, env)) {
    for (const [values, e2] of evalArgs(rest, e1)) {
      yield [[v, ...values], e2];
    }
  }
}

// dataAt(path, env): the value at the ground `data` path `path` (keys), rules evaluated, or undefined.
export function dataAt(path, env) {
  const ctx = env.ctx;
  let node = ctx.program.tree;
  for (const seg of path) {
    if (node === undefined) break;
    node = node.children.get(childKey(seg));
  }
  if (node !== undefined && node.rules !== null) {
    const ruleFn = ruleOf(node.rules.kind);
    if (ruleFn === undefined) throw new InternalError(`no rule evaluator for ${node.rules.kind}`);
    return ruleFn(node.rules, ctx);
  }
  return storeLookup(ctx.data, path);
}
