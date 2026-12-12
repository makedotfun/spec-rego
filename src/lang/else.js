// L017-else: `else` chains on complete rules and functions (DESIGN.md "Rules and documents").
//
// A chain is tried only when the definition before it gives nothing: its body never holds, its head is
// undefined under every env of the body, or a builtin in either fails unstrictly (core/definitions.js
// decides, and asks this entry for the chain). Each link then gives its own values through the same
// definition walk, in the env the definition started from -- for a function, the env its argument
// patterns matched in, so a branch reads the arguments the head bound -- and a chain of any length
// answers in order, the first link that gives anything settling it. Values travel with the branch that
// gives them (`entries`), so a conflict error names the branch's place, not the head rule's.
//
// The complete leaf landed before this one and reads a chain one link deep in its own evaluator, so a
// complete rule set that holds a chain is answered here instead, through the same agreed-value walk a
// function takes; a set without one keeps the complete leaf's evaluator untouched.

import { afterStages } from '../core/compile.js';
import { agreedValue, anyValue, definitionPairs, headValues } from '../core/definitions.js';
import { Env } from '../core/env.js';
import { CODES, regoError } from '../core/errors.js';
import { defineLexeme, defineRule, ruleOf } from '../core/registry.js';
import { noteKeywordRef } from '../core/syntax.js';
import { refPathText } from '../core/text.js';

/** The {value, rule} pairs of `rule`'s chain under `env`; `args` are a function's argument values. */
function* entries(rule, env, args = null, accepts = anyValue) {
  yield* definitionPairs(rule.else, env, args, accepts);
}

/** The values of `rule`'s chain under `env`, the registry's `else` entry (DESIGN.md "Rules and documents"). */
function* values(rule, env, args = null, accepts = anyValue) {
  for (const pair of entries(rule, env, args, accepts)) yield pair.value;
}

defineRule('else', { values, entries });

// The `.` of a ref, lexed here rather than as punctuation so a keyword heading the ref is noted for
// core/syntax.js's tokenKey before the parser reads the tokens.
function scanDot(scanner, nl) {
  const { pos: start, line, col } = scanner;
  noteKeywordRef(scanner.source, start);
  scanner.advance();
  return { type: 'punct', value: '.', text: '.', start, end: scanner.pos, line, col, nl };
}

defineLexeme('.', scanDot);

// The parser leaves an `else` branch without the line it starts at (its head rule carries one), and a
// conflict error names that line. A branch's text is its own source, from its `else` to its body's end,
// and the branches of a module stand in source order, so each is found after the rule before it.
function placeBranches(program) {
  for (const mod of program.modules) {
    let cursor = 0;
    const locate = (text) => {
      if (typeof text !== 'string' || text === '') return -1;
      const at = mod.text.indexOf(text, cursor);
      if (at >= 0) cursor = at + text.length;
      return at;
    };
    for (const rule of mod.rules) {
      locate(rule.text);
      for (let branch = rule.else; branch !== null; branch = branch.else) {
        const at = locate(branch.text);
        branch.line = at >= 0 ? mod.text.slice(0, at).split('\n').length : rule.line;
      }
    }
  }
}

afterStages(placeBranches);

// Complete rule sets under computation in a context, so a chain that reads its own rule again is OPA's
// recursion error rather than the stack's. A demand from the complete leaf's own trampoline (a set it is
// already computing, read through a chain) is not caught here: it unwinds to that trampoline, which
// computes the demanded set and starts the reader again.
const computing = new WeakMap();

function chainedValue(ruleSet, ctx) {
  const stack = computing.get(ctx) ?? [];
  const at = stack.indexOf(ruleSet);
  if (at >= 0) {
    const cycle = [...stack.slice(at), ruleSet].map((rs) => refPathText(rs.path)).join(' -> ');
    throw regoError(CODES.recursion, `rule ${refPathText(ruleSet.path)} is recursive: ${cycle}`);
  }
  stack.push(ruleSet);
  computing.set(ctx, stack);
  try {
    const what = `rule ${refPathText(ruleSet.path)} produced conflicting values`;
    const agreed = agreedValue(ruleSet, what, ctx, (rule) => definitionPairs(rule, Env.of(ctx)));
    if (agreed !== undefined) return agreed;
    // No definition answers: an assigned default beside real definitions answers here, as the complete
    // leaf's own fallback does; the default leaf puts every other default in the cache in its place.
    const dflt = ruleSet.default;
    const usable = dflt !== null && ruleSet.rules.length > 0 && dflt.value !== null && dflt.assign;
    return usable ? headValues(dflt, Env.of(ctx)).next().value : undefined;
  } finally {
    stack.pop();
  }
}

const complete = ruleOf('complete');
if (complete !== null && typeof complete === 'object' && typeof complete.value === 'function') {
  const landed = complete.value;
  complete.value = (ruleSet, ctx) => (ruleSet.rules.some((rule) => rule.else !== null)
    ? chainedValue(ruleSet, ctx)
    : landed(ruleSet, ctx));
}
