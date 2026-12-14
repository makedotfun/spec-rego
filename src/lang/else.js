// L017-else: `else` chains on complete rules and functions (DESIGN.md "Rules and documents").
//
// A rule's `else` chain is tried branch by branch, in source order, when the rule itself
// gives no value. A branch answers when its body holds and its head value gives at least
// one value, and the chain stops there; a branch that gives nothing hands over to the next
// one. Giving nothing covers all three ways OPA leaves a branch undefined: its body does
// not hold, its head value is undefined (a body that holds with an undefined value still
// falls through), and a builtin's failure set aside, which is also undefined unless the
// query is strict, where it stops the query as itself. A branch that already answered
// never lets a later one speak, and a chain no branch answers leaves the rule undefined
// (or its default, which the caller owns). The `entries` form pairs each value with the
// branch rule that gave it, so a conflict error names the else branch's line, as OPA
// does, rather than the head rule's.

import { CODES, RegoError } from '../core/errors.js';
import { anyValue, headValues } from '../core/definitions.js';
import { defineRule } from '../core/registry.js';

function isBuiltinError(err) {
  return err instanceof RegoError && (err.code === CODES.evalType || err.code === CODES.evalBuiltin);
}

// A builtin's failure inside a branch is not the branch's failure: not strict, the error
// is set aside and the branch gives nothing, so the next branch is tried; strict, it
// stops the query as itself (the caller that wraps the chain reports it the same way).
function setAside(ctx, err) {
  ctx.builtinErrors.push(err);
  if (ctx.strict) throw err;
}

/**
 * The [value, branch] pairs of the `else` chain of `rule` under `env` (with a
 * function's argument values `args`, else null): each branch's head values, accepted by
 * `accepts`, with the branch rule that gave them, stopping at the first branch that
 * answers. A value `accepts` refuses counts as not given, as in the caller's own head.
 */
export function* entries(rule, env, args, accepts = anyValue) {
  for (let branch = rule.else; branch !== null; branch = branch.else) {
    let answered = false;
    try {
      for (const value of headValues(branch, env)) {
        if (!accepts(value)) continue;
        answered = true;
        yield [value, branch];
      }
    } catch (err) {
      if (!isBuiltinError(err)) throw err;
      setAside(env.ctx, err);
    }
    if (answered) return;
  }
}

/**
 * The values of the `else` chain of `rule` under `env` (with a function's argument
 * values `args`, else null): the chain's first answering branch's values.
 */
export function* values(rule, env, args, accepts = anyValue) {
  for (const [value] of entries(rule, env, args, accepts)) yield value;
}

defineRule('else', { values, entries });
