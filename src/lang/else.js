// L017-else: `else` chains on complete rules and functions (DESIGN.md "Rules and documents"). A definition
// whose body gives no value falls to its first `else` branch, that branch to the next, and so on: the first
// branch whose body holds gives the definition's value, in the environment the definition started from (a
// function's argument bindings included). The evaluation core asks this leaf for a function's chain
// (`values`/`entries`); a complete rule set whose value the complete leaf left undefined because every
// answer sits deeper than its first branch is settled here whole (`complete`), definitions agreeing on one
// value or OPA's conflict error naming each differing value and the branch that gave it.

import { anyValue, defaultValue, headValues } from '../core/definitions.js';
import { Env } from '../core/env.js';
import { CODES, RegoError, regoError } from '../core/errors.js';
import { evalBody, evaluate } from '../core/eval.js';
import { defineRule } from '../core/registry.js';
import { refPathText, textOfCapped } from '../core/text.js';
import { equal } from '../core/value.js';

// The [value, branch] pairs of `rule`'s else chain under `env`: branches in order, and the first branch
// that gives a value `accepts` takes ends the chain, later branches never running.
function* entries(rule, env, args = null, accepts = anyValue) {
  void args;
  for (let branch = rule.else; branch !== null; branch = branch.else) {
    let defined = false;
    for (const value of headValues(branch, env)) {
      if (!accepts(value)) continue;
      defined = true;
      yield [value, branch];
    }
    if (defined) return;
  }
}

// The values of `rule`'s else chain under `env`, as the core's definitionValues asks for them.
function* values(rule, env, args = null, accepts = anyValue) {
  for (const [value] of entries(rule, env, args, accepts)) yield value;
}

// A builtin's failure inside a rule is not the rule's failure, as the complete leaf reads it: not strict,
// the call is undefined and what was collected stands; strict, it stops the query as itself.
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

// The [value, rule] pairs one complete definition gives, its whole else chain included: the first branch
// whose body holds, or the definition itself when its body holds.
function definitionEntries(rule, ctx) {
  for (let branch = rule; branch !== null; branch = branch.else) {
    const found = [];
    let bodyHeld = false;
    guarded(ctx, () => {
      for (const env of evalBody(branch.body, Env.of(ctx))) {
        bodyHeld = true;
        // An else branch carries no line of its own; its definition's line stands for it.
        const at = branch.line === undefined ? { ...branch, line: rule.line } : branch;
        if (branch.value === null) found.push([true, at]);
        else guarded(ctx, () => {
          for (const pair of evaluate(branch.value, env)) found.push([pair[0], at]);
        });
      }
    });
    if (bodyHeld) return found;
  }
  return [];
}

function conflictError(rs, first, differing) {
  const at = ([value, rule]) => `  ${textOfCapped(value, 80)} at module-${rule.module}.rego:${rule.line}`;
  const lines = [first, ...differing].map(at).join('\n');
  return regoError(CODES.evalConflict, `rule ${refPathText(rs.path)} produced conflicting values:\n${lines}`);
}

/**
 * The value of a complete rule set whose definitions carry else chains, or undefined when none answers
 * (its default then stands, L008-default). Only asked when the complete leaf found no value, which is
 * exactly when every answer sits past a first else branch; the whole set is read again so a deep answer
 * still conflicts with a differing one from another definition.
 */
function complete(rs, ctx) {
  if (!rs.rules.some((rule) => rule.else?.else != null)) return undefined;
  const per = rs.rules.map((rule) => definitionEntries(rule, ctx));
  const answering = per.find((found) => found.length > 0);
  if (answering === undefined) return defaultValue(rs, ctx);
  const first = answering[0];
  const differing = per.flatMap((found) => {
    const entry = found.find(([value]) => !equal(value, first[0]));
    return entry === undefined ? [] : [entry];
  });
  if (differing.length > 0) throw conflictError(rs, first, differing);
  return first[0];
}

defineRule('else', { values, entries, complete });
