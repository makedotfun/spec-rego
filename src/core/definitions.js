// What the definitions of one rule or function give (DESIGN.md "Rules and documents"): each definition's values, the
// one value they must agree on or OPA's conflict error, and the parts other leaves own, an `else` chain (L017-else)
// and the `default` (L008-default). A value travels with the definition that gives it, an `else` branch included,
// so a conflict error names the branch's own place. Until the else leaf lands, a chain answers with its first
// branch alone, as the evaluation core reads it.

import { Env } from './env.js';
import { CODES, RegoError, regoError } from './errors.js';
import { evalBody, evaluate } from './eval.js';
import { landedRule } from './landed.js';
import { textOf } from './text.js';
import { equal } from './value.js';

// A conflict error lists at most this many values, and quotes at most this many characters of each.
const LISTED = 10;
const QUOTED = 80;

const BUILT = new Set(['ArrayTerm', 'ObjectTerm', 'SetTerm', 'Call']);

/** The values of `rule`'s head under each env of its body: `true` for a head without one. */
export function* headValues(rule, env) {
  for (const e of evalBody(rule.body, env)) {
    if (rule.value === null) yield true;
    else for (const [value] of evaluate(rule.value, e)) yield value;
  }
}

// Before L017-else lands: the first branch alone, and only when the rule's own body does not hold.
function* firstBranch(rule, env) {
  const branch = rule.else;
  const reduced = branch.ref.path.length >= 2 || (!branch.assign && BUILT.has(branch.value?.kind));
  if (reduced || !evalBody(rule.body, env).next().done) return;
  for (const value of headValues(branch, env)) yield { value, rule: branch };
}

/** The `accepts` of a caller that takes every value. */
export const anyValue = () => true;

// A builtin's failure inside a definition is not the definition's failure: not strict, the call is simply
// undefined, so whatever was collected before it stands and an `else` chain still answers when nothing was; strict,
// it stops the query as itself. Every other RegoError (a nested conflict, a merge error) passes straight through.
function* guarded(env, values) {
  try {
    yield* values;
  } catch (err) {
    const builtin = err instanceof RegoError
      && (err.code === CODES.evalType || err.code === CODES.evalBuiltin);
    if (!builtin) throw err;
    env.ctx.builtinErrors.push(err);
    if (env.ctx.strict) throw err;
  }
}

/**
 * The {value, rule} pairs the definition `rule` gives under `env` (the Env its body starts from): its head's, or,
 * when it gives none -- its body never holds, its head is undefined under every env of the body, or a builtin in
 * either fails unstrictly -- its `else` chain's, each pair naming the branch that gives it. `args` are a function's
 * argument values; a value `accepts(value)` refuses, one a call's output cannot take, counts as not given.
 */
export function* definitionPairs(rule, env, args = null, accepts = anyValue) {
  let defined = false;
  for (const value of guarded(env, headValues(rule, env))) {
    if (!accepts(value)) continue;
    defined = true;
    yield { value, rule };
  }
  if (defined || rule.else === null) return;
  const entries = landedRule('else', 'entries');
  const chain = entries !== undefined
    ? entries(rule, env, args, accepts)
    : firstBranch(rule, env);
  for (const pair of chain) if (accepts(pair.value)) yield pair;
}

/** The pairs `definitionPairs` gives; the name the functions leaf reads them by. */
export const definitionValues = definitionPairs;

/** The value of `ruleSet`'s default under `ctx`, or undefined. */
export function defaultValue(ruleSet, ctx) {
  const rule = ruleSet.default;
  if (rule === null) return undefined;
  const value = landedRule('default', 'value');
  if (value !== undefined) return value(ruleSet, ctx);
  const reduced = ruleSet.rules.length === 0 || !rule.assign || rule.value === null || rule.ref.path.length >= 2;
  return reduced ? undefined : headValues(rule, Env.of(ctx)).next().value;
}

function constantOf(term) {
  if (term === null) return true;
  return term.kind === 'Scalar' ? term.value : undefined;
}

// Whether every definition, its chain included, has the one constant as its value: the first answer settles it, and
// what the bodies after it would do is never seen (OPA's early exit).
function settledByFirst(rules) {
  const constant = constantOf(rules[0]?.value ?? null);
  const same = (rule) => {
    const own = constantOf(rule.value);
    return own !== undefined && equal(own, constant) && (rule.else === null || same(rule.else));
  };
  return constant !== undefined && rules.every(same);
}

// A value as an error quotes it: its text on one line, runs of spaces made one, cut to QUOTED characters.
function quoted(value) {
  const text = [...textOf(value).replace(/ {2,}/g, ' ')];
  return text.length > QUOTED ? `${text.slice(0, QUOTED).join('')}...` : text.join('');
}

// The first value found and, for each rule, the first value it gives that differs from it: at most LISTED of them,
// and whether there are more. The search starts over once a conflict is certain: a builtin's error on the way is
// nobody's answer any more, and any other error only ends the list.
function conflicting(rules, ctx, valuesOf) {
  const found = [];
  const { strict, builtinErrors } = ctx;
  const errors = builtinErrors.length;
  ctx.strict = false;
  try {
    for (const rule of rules) {
      for (const pair of valuesOf(rule)) {
        if (found.length > 0 && equal(pair.value, found[0].value)) continue;
        if (found.length === LISTED) return { found, more: true };
        found.push(pair);
        if (found.length > 1) break;
      }
    }
  } catch (err) {
    if (!(err instanceof RegoError)) throw err;
  } finally {
    ctx.strict = strict;
    builtinErrors.length = errors;
  }
  return { found, more: false };
}

function conflictError(what, { found, more }) {
  const lines = found.map(({ value, rule }) => `\n  ${quoted(value)} at module-${rule.module}.rego:${rule.line}`);
  return regoError(CODES.evalConflict, `${what}:${lines.join('')}${more ? '\n  ...' : ''}`);
}

/**
 * The one value of `ruleSet`'s definitions under `ctx`, or undefined when none gives any. `valuesOf(rule)` iterates
 * the {value, rule} pairs of a definition. Definitions that disagree are an eval_conflict_error: `what` (the rule
 * or function), then each value that takes part and the place of the definition that gives it.
 */
export function agreedValue(ruleSet, what, ctx, valuesOf) {
  const settled = settledByFirst(ruleSet.rules);
  let agreed;
  for (const rule of ruleSet.rules) {
    for (const pair of valuesOf(rule)) {
      if (settled) return pair.value;
      if (agreed === undefined) agreed = pair.value;
      else if (!equal(pair.value, agreed)) throw conflictError(what, conflicting(ruleSet.rules, ctx, valuesOf));
    }
  }
  return agreed;
}
