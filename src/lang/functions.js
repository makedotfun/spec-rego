// L011-functions: Functions: `f(x) := y if …`, `f(x) if …`, several definitions, arguments
// matched as patterns, the output argument, the conflict error (DESIGN.md "Rules and
// documents").
//
// A call evaluates its argument terms left to right, then every definition of the function
// is tried on those values: the definition's argument patterns are matched against them
// (variables bind, arrays and objects destructure, anything else must equal), its body runs
// under a fresh Env with those bindings, and its head value — `true` for a bare head — is
// what it gives. The definitions must agree: two different values are OPA's
// eval_conflict_error naming the first value and, for each definition, the first value it
// gives that differs. No definition giving a value is undefined, unless the function has a
// default (L008-default), which then answers. A builtin error inside a definition makes
// that definition give nothing more, the values it already gave standing; strict builtin
// errors stop the query with the error instead.
//
// The output argument, `f(x, y)`, is matched against the result and the call answers
// `true`. A value the output cannot take counts as not given, as in OPA: it takes no part
// in a conflict, and when every definition's value is refused that way the default answers.

import { agreedValue, anyValue, defaultValue, definitionValues } from '../core/definitions.js';
import { Env } from '../core/env.js';
import { CODES, RegoError, regoError } from '../core/errors.js';
import { evaluate, intercept, match } from '../core/eval.js';
import { equal, isArray, isObject } from '../core/value.js';
import { defineRule } from '../core/registry.js';
import { nodeAt } from '../core/rule-tree.js';
import { refPathText } from '../core/text.js';
import { evalArgs, emitResult } from '../eval/eval/builtins.js';

// Matching an argument (or output) pattern against a known value. Arrays and objects
// destructure here rather than through the core matcher, because an object pattern may
// name one key twice (`f({"a": x, "a": y})` binds both, as in OPA): the distinct keys
// must still be exactly the value's keys.
function* matchPattern(pattern, value, env) {
  if (pattern.kind === 'ArrayTerm') {
    if (!isArray(value) || value.length !== pattern.items.length) return;
    yield* matchArgs(pattern.items, value, env);
    return;
  }
  if (pattern.kind === 'ObjectTerm') {
    if (!isObject(value)) return;
    yield* matchEntries(pattern.entries, value, env, 0, []);
    return;
  }
  yield* match(pattern, value, env);
}

function* matchEntries(entries, value, env, index, seen) {
  if (index === entries.length) {
    if (seen.length === value.size) yield env;
    return;
  }
  const [keyTerm, valueTerm] = entries[index];
  for (const [key, e] of evaluate(keyTerm, env)) {
    const found = value.get(key);
    if (found === undefined) continue;
    const nextSeen = seen.some((k) => equal(k, key)) ? seen : [...seen, key];
    if (nextSeen.length > value.size) continue;
    for (const bound of matchPattern(valueTerm, found, e)) {
      yield* matchEntries(entries, value, bound, index + 1, nextSeen);
    }
  }
}

function* matchArgs(patterns, vals, env, index = 0) {
  if (index === patterns.length) {
    yield env;
    return;
  }
  for (const e of matchPattern(patterns[index], vals[index], env)) {
    yield* matchArgs(patterns, vals, e, index + 1);
  }
}

// Runs `run`, setting a builtin's error aside in the context (and rethrowing it when
// strict): the failure of one definition is not the failure of the call.
function guarded(ctx, run) {
  try {
    run();
  } catch (err) {
    const builtin = err instanceof RegoError
      && (err.code === CODES.evalType || err.code === CODES.evalBuiltin);
    if (!builtin) throw err;
    ctx.builtinErrors.push(err);
    if (ctx.strict) throw err;
  }
}

// The values one definition gives on the argument values `args`, in evaluation order.
function givenBy(rule, args, ctx, accepts) {
  const found = [];
  if ((rule.args ?? []).length !== args.length) return found;
  guarded(ctx, () => {
    for (const env of matchArgs(rule.args ?? [], args, Env.of(ctx))) {
      guarded(ctx, () => {
        for (const value of definitionValues(rule, env, args, accepts)) found.push(value);
      });
    }
  });
  return found;
}

// The function's values on `args`: the one value its definitions agree on, the default
// when they give none `accepts` takes, or nothing.
function callValues(ruleSet, args, env, accepts) {
  const { ctx } = env;
  const depth = (ctx.fnDepth ?? 0) + 1;
  if (depth > 100) {
    throw regoError(CODES.recursion, `function ${refPathText(ruleSet.path)} is recursive`);
  }
  ctx.fnDepth = depth;
  try {
    const what = `function ${refPathText(ruleSet.path)} produced conflicting values for the same inputs`;
    const agreed = agreedValue(ruleSet, what, ctx, (rule) => givenBy(rule, args, ctx, accepts));
    const value = agreed === undefined ? defaultValue(ruleSet, ctx) : agreed;
    return value === undefined || !accepts(value) ? [] : [value];
  } finally {
    ctx.fnDepth = depth - 1;
  }
}

/** callFunction(ruleSet, args, env): every value of the function `ruleSet` on the argument values `args`. */
export function callFunction(ruleSet, args, env) {
  return callValues(ruleSet, args, env, anyValue);
}

defineRule('function', { call: callFunction });

// Whether the output term can take `value` under `env`; a builtin error in the term
// itself refuses the value, as an undefined output does.
function acceptsOutput(output, env) {
  return (value) => {
    let taken = false;
    guarded(env.ctx, () => {
      taken = !matchPattern(output, value, env).next().done;
    });
    return taken;
  };
}

function* functionCall(call, ruleSet, env) {
  const arity = ruleSet.rules[0]?.args?.length ?? ruleSet.default?.args?.length ?? 0;
  const hasOut = call.args.length === arity + 1;
  if (call.args.length !== arity && !hasOut) return;
  const inputTerms = hasOut ? call.args.slice(0, arity) : call.args;
  const output = hasOut ? call.args[arity] : null;
  for (const [vals, e] of evalArgs(inputTerms, env)) {
    const accepts = output === null ? anyValue : acceptsOutput(output, e);
    for (const value of callValues(ruleSet, vals, e, accepts)) {
      if (output === null) yield* emitResult(value, null, e);
      else for (const bound of matchPattern(output, value, e)) yield [true, bound];
    }
  }
}

intercept('node', 'Call', (call, env, next) => {
  if (call.target?.kind !== 'function') return next();
  const ruleSet = nodeAt(env.ctx.program.tree, call.target.path)?.rules;
  return ruleSet ? functionCall(call, ruleSet, env) : next();
});
