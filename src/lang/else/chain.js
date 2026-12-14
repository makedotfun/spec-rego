// The values one definition gives through its `else` chain (L017-else, DESIGN.md
// "Rules and documents"): a branch answers when it gives at least one value the
// caller accepts, and only then is the chain left; a branch whose body holds but
// whose head term is undefined for every environment gives nothing, so the next
// branch is tried, as is a branch whose body never holds. A value of `false`
// is a value like any other and stops the chain.

import { Env } from '../../core/env.js';
import { CODES, RegoError, regoError } from '../../core/errors.js';
import { evalBody, evaluate } from '../../core/eval.js';
import { textOf } from '../../core/text.js';
import { equal } from '../../core/value.js';

const LISTED = 10;
const QUOTED = 80;

const isBuiltinError = (err) => err instanceof RegoError
  && (err.code === CODES.evalType || err.code === CODES.evalBuiltin);

// A builtin's failure inside a branch makes that part of the branch undefined:
// the error is set aside for the strict switch, and the branch goes on without
// whatever the failed call would have given.
function setAside(ctx, err) {
  ctx.builtinErrors.push(err);
}

// The constant a head term stands for before any body runs, or undefined when
// the head is not a plain scalar (a missing head value is `true`).
function constantOf(term) {
  if (term === null) return true;
  return term.kind === 'Scalar' ? term.value : undefined;
}

// The one constant every definition and every branch of theirs gives, when
// they all give the same plain scalar: then OPA stops at the first answer it
// finds, and a caller that refuses that constant is refused without any body
// running at all. Answers [true, constant] or [false, undefined].
function settledConstant(rules) {
  let found = false;
  let constant;
  for (const rule of rules) {
    for (let branch = rule; branch !== null; branch = branch.else) {
      const own = constantOf(branch.value);
      if (own === undefined) return [false, undefined];
      if (!found) {
        found = true;
        constant = own;
      } else if (!equal(own, constant)) return [false, undefined];
    }
  }
  return [found, constant];
}

function isGround(term) {
  switch (term?.kind) {
    case undefined:
    case 'Scalar':
      return true;
    case 'ArrayTerm':
    case 'SetTerm':
      return term.items.every((item) => isGround(item));
    case 'ObjectTerm':
      return term.entries.flat().every((part) => isGround(part));
    default:
      return false;
  }
}

// The value of a ground head term, for a conflict listing whose branch failed
// before its head could be read in the ordinary way: OPA still names the
// value such a head stands for. Undefined when the head is not ground.
function groundValue(term, ctx) {
  if (!isGround(term)) return undefined;
  if (term === null) return true;
  const step = evaluate(term, Env.of(ctx))[Symbol.iterator]().next();
  return step.done ? undefined : step.value[0];
}

// The accepted head values of one branch under `env`, each as {value, rule}
// with the branch that gave it. A failure that is no builtin's (a nested
// conflict, say) ends the branch as one {error, rule} entry, so a caller
// collecting a conflict listing can still name the branch it came from.
function* branchCandidates(branch, env, accepts) {
  const { ctx } = env;
  const bodies = evalBody(branch.body, env)[Symbol.iterator]();
  for (;;) {
    let step;
    try {
      step = bodies.next();
    } catch (err) {
      if (isBuiltinError(err)) {
        setAside(ctx, err);
        return;
      }
      if (err instanceof RegoError) {
        yield { error: err, rule: branch };
        return;
      }
      throw err;
    }
    if (step.done) return;
    if (branch.value === null) {
      if (accepts(true)) yield { value: true, rule: branch };
      continue;
    }
    const heads = evaluate(branch.value, step.value)[Symbol.iterator]();
    for (;;) {
      let head;
      try {
        head = heads.next();
      } catch (err) {
        if (isBuiltinError(err)) {
          setAside(ctx, err);
          break;
        }
        if (err instanceof RegoError) {
          yield { error: err, rule: branch };
          return;
        }
        throw err;
      }
      if (head.done) break;
      if (accepts(head.value[0])) yield { value: head.value[0], rule: branch };
    }
  }
}

// The candidates of one definition: for each starting environment (a complete
// rule's one, a function's argument matches), the first branch of the chain
// that gives an accepted value gives all of the definition's candidates for
// that environment, and the branches after it are not tried.
export function* definitionCandidates(rule, envs, accepts) {
  const starts = envs[Symbol.iterator]();
  for (;;) {
    let step;
    try {
      step = starts.next();
    } catch (err) {
      if (err instanceof RegoError) {
        yield { error: err, rule };
        return;
      }
      throw err;
    }
    if (step.done) return;
    for (let branch = rule; branch !== null; branch = branch.else) {
      let gave = false;
      for (const entry of branchCandidates(branch, step.value, accepts)) {
        if (entry.error !== undefined) {
          yield entry;
          return;
        }
        gave = true;
        yield entry;
      }
      if (gave) break;
    }
  }
}

// A value as a conflict error quotes it: its text on one line, runs of spaces
// made one, cut to QUOTED characters with an ellipsis after them.
function quoted(value) {
  const runes = Array.from(textOf(value).replaceAll(/ {2,}/g, ' '));
  if (runes.length <= QUOTED) return runes.join('');
  return runes.slice(0, QUOTED).join('').concat('...');
}

// OPA's conflict error for `what`, listing the first value found and then, for
// each definition, the first value it gives that differs from that one: at
// most LISTED values in all, an ellipsis line standing for any more. The
// definitions run again for the listing; a builtin's error on the way is
// nobody's answer any more, and a branch that fails outright still names its
// ground head value when it has one.
function conflictError(rules, ctx, what, accepts, envsOf, first) {
  const found = [first];
  let more = false;
  const { strict } = ctx;
  const errors = ctx.builtinErrors.length;
  ctx.strict = false;
  const add = (entry) => {
    if (found.length === LISTED) {
      more = true;
      return false;
    }
    found.push(entry);
    return true;
  };
  try {
    listing: for (const rule of rules) {
      for (const entry of definitionCandidates(rule, envsOf(rule), accepts)) {
        if (entry.error !== undefined) {
          const ground = groundValue(entry.rule.value, ctx);
          const differs = ground !== undefined && accepts(ground) && !equal(ground, first.value);
          if (differs && !add({ value: ground, rule: entry.rule })) break listing;
          break;
        }
        if (equal(entry.value, first.value)) continue;
        if (!add(entry)) break listing;
        break;
      }
    }
  } catch (err) {
    if (!(err instanceof RegoError)) throw err;
  } finally {
    ctx.strict = strict;
    ctx.builtinErrors.length = errors;
  }
  let message = `${what}:`;
  for (const { value, rule } of found) {
    message += `\n  ${quoted(value)} at module-${rule.module}.rego:${rule.line}`;
  }
  if (more) message += '\n  ...';
  return regoError(CODES.evalConflict, message);
}

/**
 * The one value the definitions `rules` give under `ctx`, or undefined when
 * none of them gives a value `accepts` takes: `envsOf(rule)` gives a
 * definition's starting environments. Definitions that disagree on an
 * accepted value are OPA's eval_conflict_error under the heading `what`.
 */
export function agreedChainValue(rules, ctx, what, accepts, envsOf) {
  const [settled, constant] = settledConstant(rules);
  if (settled && !accepts(constant)) return undefined;
  let first = null;
  for (const rule of rules) {
    for (const entry of definitionCandidates(rule, envsOf(rule), accepts)) {
      if (entry.error !== undefined) throw entry.error;
      if (settled) return entry.value;
      if (first === null) first = entry;
      else if (!equal(entry.value, first.value)) {
        throw conflictError(rules, ctx, what, accepts, envsOf, first);
      }
    }
  }
  return first === null ? undefined : first.value;
}
