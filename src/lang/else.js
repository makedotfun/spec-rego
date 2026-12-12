// L017-else: `else` chains on complete rules and functions (DESIGN.md "Rules and documents").
//
// A definition with a chain is tried branch by branch, in source order: the first branch that
// gives a value gives the definition's value, and no later branch is tried. A branch gives a
// value when its body holds and its head term is defined under some answer of the body (`true`
// for a branch with no head value, as `else if { ... }`); a body that never holds, a head that
// is undefined under every answer, and a builtin error that makes the branch undefined (set
// aside, or thrown at once when strict) all fall through to the next branch. A defined `false`
// is a value and stops the chain. A function's branches start from the environment its argument
// patterns matched in, so the argument variables are bound in every branch; a call whose
// arguments match no pattern never reaches the chain, as OPA has it.
//
// The registry entry is `values(rule, env, args, accepts)`, the chain's values after `rule`
// itself, which core/definitions.js asks for a function, and `entries`, the same values each
// with the branch that gave it, so a conflict error names the `else` line a value came from.
// A complete rule set with a chain is computed here too (`completeValue`, asked by the rule
// cache in core/env.js): the complete leaf's own evaluator answers a chain with its first
// branch alone, the reduced reading it had before this leaf landed. Here the set's value is
// core/rule-values.js's singleValue over every definition's chain, which is also OPA's early
// exit (definitions that all give one ground value stop at the first that holds) and its
// conflict error, and a set no definition defines asks the default leaf as usual.

import { afterStages } from '../core/compile.js';
import { stepOf } from '../core/definitions.js';
import { Env } from '../core/env.js';
import { CODES, regoError } from '../core/errors.js';
import { evalBody, evaluate } from '../core/eval.js';
import { defineRule } from '../core/registry.js';
import { singleValue } from '../core/rule-values.js';
import { refPathText } from '../core/text.js';

const anyValue = () => true;

// The [value, branch] pairs one branch gives under `env`: its head's values under each answer
// of its body. With `once`, the first accepted value alone (the early exit above). A head that
// fails under one answer is tried under the next; a body that fails ends the branch, keeping
// whatever it already gave.
function* branchEntries(branch, env, accepts, once) {
  const { ctx } = env;
  const body = evalBody(branch.body, env)[Symbol.iterator]();
  for (let step = stepOf(body, ctx); step !== null; step = stepOf(body, ctx)) {
    if (branch.value === null) {
      if (accepts(true)) yield [true, branch];
      if (once) return;
      continue;
    }
    const head = evaluate(branch.value, step.value)[Symbol.iterator]();
    for (let pair = stepOf(head, ctx); pair !== null; pair = stepOf(head, ctx)) {
      const value = pair.value[0];
      if (accepts(value)) yield [value, branch];
      if (once) return;
    }
  }
}

// The pairs a whole definition gives: its first answering branch's, and no later branch's. A
// value `accepts` refuses (one a call's output cannot take) counts as not given, as in
// core/definitions.js, so a branch whose values are all refused falls through too.
function* definitionEntries(rule, env, accepts, once) {
  for (let branch = rule; branch !== null && branch !== undefined; branch = branch.else) {
    let given = false;
    for (const entry of branchEntries(branch, env, accepts, once)) {
      given = true;
      yield entry;
      if (once) return;
    }
    if (given) return;
  }
}

/** The [value, branch] pairs of `rule`'s else chain under `env` (its arguments matched there). */
function entries(rule, env, _args = null, accepts = anyValue) {
  return rule.else === null ? [] : definitionEntries(rule.else, env, accepts, false);
}

/** The values of `rule`'s else chain under `env`: the registry's `values` for this leaf. */
function* values(rule, env, args = null, accepts = anyValue) {
  for (const [value] of entries(rule, env, args, accepts)) yield value;
}

// Complete rule sets being computed in a context, so a chain that reads its own rule set (the
// compiler's recursion stage is another leaf) is the recursion error, not the stack's.
const computing = new WeakMap();

/** The value of a complete rule set with an else chain under `ctx`, or undefined. */
function completeValue(ruleSet, ctx) {
  const stack = computing.get(ctx) ?? [];
  if (stack.includes(ruleSet)) {
    const cycle = [...stack.slice(stack.indexOf(ruleSet)), ruleSet]
      .map((rs) => refPathText(rs.path)).join(' -> ');
    throw regoError(CODES.recursion, `rule ${refPathText(ruleSet.path)} is recursive: ${cycle}`);
  }
  stack.push(ruleSet);
  computing.set(ctx, stack);
  try {
    const message = `rule ${refPathText(ruleSet.path)} produced conflicting values`;
    return singleValue(ruleSet, ctx, message,
      (rule, once) => definitionEntries(rule, Env.of(ctx), anyValue, once));
  } finally {
    stack.pop();
  }
}

// The parser keeps no line on an else branch, and a conflict error names the line of the
// `else` a value came from, so each branch is given its line here: the branch's own source
// text found in its module's, after the definition before it, counted from that definition's
// line (a module's text starts at its package, so lines are relative to a rule, not absolute).
function annotateModule(mod) {
  let cursor = 0;
  for (const rule of mod.rules) {
    const at = mod.text.indexOf(rule.text, cursor);
    if (at < 0) continue;
    let from = at + rule.text.length;
    let line = rule.line;
    let counted = at;
    for (let branch = rule.else; branch !== null; branch = branch.else) {
      const found = mod.text.indexOf(branch.text, from);
      if (found < 0) break;
      line += mod.text.slice(counted, found).split('\n').length - 1;
      branch.line = line;
      branch.col = found - mod.text.lastIndexOf('\n', found - 1);
      counted = found;
      from = found + branch.text.length;
    }
    cursor = from;
  }
}

afterStages((program) => program.modules.forEach(annotateModule));

defineRule('else', { values, entries, completeValue });
