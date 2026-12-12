// What the definitions of one rule or function give (DESIGN.md "Rules and documents"): each definition's values, the
// one value they must agree on or OPA's conflict error, and the parts other leaves own, an `else` chain (L017-else)
// and the `default` (L008-default). Until those two land, a chain answers with its first branch alone and a default
// only beside other definitions, as the evaluation core reads them. A definition's values carry the branch that
// gave each one ({value, rule}), so a conflict error names the `else` line a value came from, not its definition's.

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

const isBuiltinError = (err) => err instanceof RegoError
  && (err.code === CODES.evalType || err.code === CODES.evalBuiltin);

/**
 * One step of `iterator`, or null when it is done or a builtin error ended it. That error makes
 * the branch it came from undefined: it is set aside for the strict switch (the query answers
 * with the first one set aside), and strict it stops the query at once. Any other error (a
 * nested conflict, a demand for another rule set) passes through.
 */
export function stepOf(iterator, ctx) {
  try {
    const step = iterator.next();
    return step.done ? null : step;
  } catch (err) {
    if (!isBuiltinError(err)) throw err;
    if (ctx.builtinErrors[ctx.builtinErrors.length - 1] !== err) ctx.builtinErrors.push(err);
    if (ctx.strict) throw err;
    return null;
  }
}

/** The values of `rule`'s head under each env of its body: `true` for a head without one. */
export function* headValues(rule, env) {
  for (const e of evalBody(rule.body, env)) {
    if (rule.value === null) yield true;
    else {
      const head = evaluate(rule.value, e)[Symbol.iterator]();
      for (let pair = stepOf(head, env.ctx); pair !== null; pair = stepOf(head, env.ctx)) {
        yield pair.value[0];
      }
    }
  }
}

// Before L017-else lands: the first branch alone, and only when the rule's own body does not hold.
function* firstBranch(rule, env) {
  const branch = rule.else;
  const reduced = branch.ref.path.length >= 2 || (!branch.assign && BUILT.has(branch.value?.kind));
  if (reduced || !evalBody(rule.body, env).next().done) return;
  yield* headValues(branch, env);
}

/** The `accepts` of a caller that takes every value. */
export const anyValue = () => true;

/**
 * The values the definition `rule` gives under `env` (the Env its body starts from), each with the branch that gave
 * it: its head's, or, when it gives none (its body never holds, its head is always undefined, or a builtin error
 * made it undefined), its `else` chain's. `args` are a function's argument values; a value `accepts(value)` refuses,
 * one a call's output cannot take, counts as not given.
 */
export function* definitionValues(rule, env, args = null, accepts = anyValue) {
  let defined = false;
  const own = headValues(rule, env)[Symbol.iterator]();
  for (let step = stepOf(own, env.ctx); step !== null; step = stepOf(own, env.ctx)) {
    if (!accepts(step.value)) continue;
    defined = true;
    yield { value: step.value, rule };
  }
  if (defined || rule.else === null) return;
  const entries = landedRule('else', 'entries');
  if (entries !== undefined) {
    for (const [value, branch] of entries(rule, env, args, accepts)) {
      if (accepts(value)) yield { value, rule: branch };
    }
    return;
  }
  for (const value of firstBranch(rule, env)) if (accepts(value)) yield { value, rule: rule.else };
}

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
      for (const item of valuesOf(rule)) {
        const { value, rule: from } = entryOf(item, rule);
        if (found.length > 0 && equal(value, found[0].value)) continue;
        if (found.length === LISTED) return { found, more: true };
        found.push({ value, rule: from });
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

// A value of a definition, with the branch that gave it; a bare value stands for its rule's own.
const entryOf = (item, rule) => (item !== null && typeof item === 'object'
  && 'value' in item && 'rule' in item ? item : { value: item, rule });

/**
 * The one value of `ruleSet`'s definitions under `ctx`, or undefined when none gives any. `valuesOf(rule)` iterates
 * the values of a definition, each bare or with its branch as definitionValues gives them. Definitions that disagree
 * are an eval_conflict_error: `what` (the rule or function), then each value that takes part and the place of the
 * branch that gives it.
 */
export function agreedValue(ruleSet, what, ctx, valuesOf) {
  const settled = settledByFirst(ruleSet.rules);
  let agreed;
  for (const rule of ruleSet.rules) {
    for (const item of valuesOf(rule)) {
      const { value } = entryOf(item, rule);
      if (settled) return value;
      if (agreed === undefined) agreed = value;
      else if (!equal(value, agreed)) throw conflictError(what, conflicting(ruleSet.rules, ctx, valuesOf));
    }
  }
  return agreed;
}
