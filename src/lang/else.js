// L017-else: `else` chains on complete rules and functions (DESIGN.md "Rules and documents"). A definition
// whose body gives it no value — the body never holds, or its head value is undefined, or (a function's
// output argument) the value is one the call cannot take — falls to its `else` branch, and a branch that
// gives no value falls to the next, so the first branch that answers stands. Each branch's body runs under
// the env the definition started from (a function's arguments already matched there), and a branch with no
// value written answers `true`. The `values` entry serves the evaluation core's definition walk (functions);
// `entries` answers the same walk with the branch that gave each value, for a complete rule's conflict error.
// A function call carrying an output argument is answered here when its rule set has a chain: the output
// refuses the values it cannot take, and a refused value is no value at all — no conflict, and the chain
// falls through to the branch whose value the output takes.

import { agreedValue, defaultValue, definitionValues } from '../core/definitions.js';
import { Env } from '../core/env.js';
import { CODES, regoError } from '../core/errors.js';
import { intercept, match } from '../core/eval.js';
import { defineRule } from '../core/registry.js';
import { nodeAt } from '../core/rule-tree.js';
import { argumentValues, chainValues, refText, ruleValues, singleValue } from '../core/rule-values.js';
import { refPathText } from '../core/text.js';

/**
 * The [value, branch] pairs of `rule`'s else chain under `env`: the first branch that gives a value
 * `accepts` takes, its accepted values. `args` are a function's argument values, already matched into
 * `env` by the caller.
 */
function* entries(rule, env, args, accepts = () => true) {
  for (let branch = rule.else; branch !== null; branch = branch.else) {
    let gave = false;
    for (const pair of ruleValues(branch, [env])) {
      if (!accepts(pair[0])) continue;
      gave = true;
      yield pair;
    }
    if (gave) return;
  }
}

/** The values of `rule`'s else chain under `env`: the first branch that gives a value `accepts` takes. */
function* values(rule, env, args, accepts = () => true) {
  for (const [value] of entries(rule, env, args, accepts)) yield value;
}

// The [value, rule] pairs of one complete definition under `start`: its head's, or, when it gives none,
// its else chain's.
function* definitionEntries(rule, start, once) {
  let gave = false;
  for (const pair of ruleValues(rule, [start], once)) {
    gave = true;
    yield pair;
  }
  if (!gave && rule.else !== null) yield* chainValues(rule, start, null);
}

// Complete rule sets being computed through their else chains, per context, so a set that reads itself
// through a chain is the recursion error rather than the stack's.
const computing = new WeakMap();

/**
 * The value of a complete rule set `set` one of whose rules carries an else chain, under `ctx` with bodies
 * starting at `start`: the one value its definitions give (their chains included), the conflict error when
 * they disagree, the default when none gives any.
 */
function complete(set, ctx, start) {
  const stack = computing.get(ctx) ?? [];
  const at = stack.indexOf(set);
  if (at !== -1) {
    const cycle = [...stack.slice(at), set].map((s) => refText(s.path)).join(' -> ');
    throw regoError(CODES.recursion, `rule ${refText(set.path)} is recursive: ${cycle}`);
  }
  computing.set(ctx, [...stack, set]);
  try {
    const message = `rule ${refText(set.path)} produced conflicting values`;
    return singleValue(set, ctx, message, (rule, once) => definitionEntries(rule, start, once));
  } finally {
    computing.set(ctx, stack);
  }
}

defineRule('else', { values, entries, complete });

// The envs under which the argument patterns `patterns` match the argument values `args`.
function* matchArgs(patterns, args, env, index) {
  if (index === patterns.length) {
    yield env;
    return;
  }
  for (const e of match(patterns[index], args[index], env)) yield* matchArgs(patterns, args, e, index + 1);
}

// Output-argument calls under way in a context, so a function that calls itself through one without end
// is OPA's recursion error rather than the stack's. Entering answers the way back out.
const underway = new WeakMap();

function enterCall(ctx, ruleSet) {
  const depth = (underway.get(ctx) ?? 0) + 1;
  if (depth > 100) throw regoError(CODES.recursion, `function ${refPathText(ruleSet.path)} is recursive`);
  underway.set(ctx, depth);
  return () => underway.set(ctx, depth - 1);
}

function* outputCallValues(call, ruleSet, env, arity) {
  const { ctx } = env;
  const leave = enterCall(ctx, ruleSet);
  try {
    const output = call.args[arity];
    for (const [args, e] of argumentValues(call.args.slice(0, arity), env, 0, [])) {
      const accepts = (value) => !match(output, value, e).next().done;
      const valuesOf = function* valuesOf(rule) {
        for (const start of matchArgs(rule.args ?? [], args, Env.of(ctx), 0)) {
          yield* definitionValues(rule, start, args, accepts);
        }
      };
      const what = `function ${refPathText(ruleSet.path)} produced conflicting values for the same inputs`;
      const value = agreedValue(ruleSet, what, ctx, valuesOf);
      const answer = value === undefined ? defaultValue(ruleSet, ctx) : value;
      if (answer === undefined) continue;
      for (const bound of match(output, answer, e)) yield [true, bound];
    }
  } finally {
    leave();
  }
}

intercept('node', 'Call', (call, env, next) => {
  if (call.target?.kind !== 'function') return next();
  const ruleSet = nodeAt(env.ctx.program.tree, call.target.path)?.rules;
  if (!ruleSet || !ruleSet.rules.some((rule) => rule.else !== null)) return next();
  const arity = ruleSet.rules[0]?.args?.length ?? ruleSet.default?.args?.length ?? 0;
  if (call.args.length !== arity + 1) return next();
  return outputCallValues(call, ruleSet, env, arity);
});
