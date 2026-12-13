// The `modules` compile stage (L004-modules): builds the rule tree and
// resolves each rule name used in its package to its ref, and each call's
// target. A rule named `data` or `input`, a function argument binding one of
// those names, or a rule body assigning to one is a `rego_compile_error`; the
// stage throws one RegoError holding every such error, in OPA's order, and
// the stages after it never run.
//
// The stage also makes the conservative safety check G01 needs: a variable
// that no argument, assignment, unification, ref iteration, call output, or
// import can bind is OPA's `rego_unsafe_var_error`, reported for the first
// such variable in source order. This is not L031's reordering safety stage;
// it only refuses variables that are unsafe under every ordering, so a body
// OPA can reorder still reaches evaluation (and its later leaf) here. The
// term and literal halves of the check live in modules/locals.js and
// modules/resolve.js, beside the locals and resolution they read.

import { CODES, compileErrors, regoError } from '../core/errors.js';
import { defineStage } from '../core/registry.js';
import {
  addAll, isRootName, safetyPatternUses, safetyPatternVars, safetyTermBinders, safetyTermUses,
} from './modules/locals.js';
import {
  importRoots, resolveProgram, safetyBodyBinders, safetyFixedPoint, safetyLiteralUses,
} from './modules/resolve.js';
import { buildTree, shadowErrors } from './modules/tree.js';

/** The `modules` stage: shadow errors, the tree, the names and call targets, then safety. */
function modulesStage(program) {
  const errors = shadowErrors(program.modules);
  if (errors.length > 0) throw compileErrors(errors);
  program.tree = buildTree(program.modules);
  resolveProgram(program);
  checkSafety(program);
}

defineStage('modules', modulesStage);

export { treeNodeAt } from './modules/tree.js';

/** The unsafe variable uses of a rule head's path segments. */
function headUses(rule, safe, ctx) {
  const uses = [];
  for (const segment of rule.ref.path) {
    if (segment.kind === 'Var') {
      if (!safe.has(segment.name)) uses.push(segment.name);
    } else uses.push(...safetyTermUses(segment, safe, ctx));
  }
  return uses;
}

/** The variables a rule can bind under `safe`: its body, value, key, and head segments. */
function ruleBinders(rule, safe, ctx) {
  const binders = safetyBodyBinders(rule.body, safe, ctx);
  if (rule.value !== null) addAll(binders, safetyTermBinders(rule.value, safe, ctx));
  if (rule.key !== null) addAll(binders, safetyTermBinders(rule.key, safe, ctx));
  for (const segment of rule.ref.path) {
    if (segment.kind !== 'Var') addAll(binders, safetyTermBinders(segment, safe, ctx));
  }
  return binders;
}

/** The first unsafe variable of a rule (its args only when `checkArgs`), or null. */
function firstUnsafeInRule(rule, initial, ctx, checkArgs) {
  const safe = safetyFixedPoint(initial, (known) => ruleBinders(rule, known, ctx));
  const candidates = [];
  if (checkArgs && rule.args !== null) {
    candidates.push(...rule.args.flatMap((arg) => safetyPatternUses(arg, safe, ctx)));
  }
  candidates.push(...headUses(rule, safe, ctx));
  if (rule.kind === 'set' && rule.key !== null) candidates.push(...safetyTermUses(rule.key, safe, ctx));
  if (rule.value !== null) candidates.push(...safetyTermUses(rule.value, safe, ctx));
  candidates.push(...rule.body.flatMap((literal) => safetyLiteralUses(literal, safe, ctx)));
  return candidates.find((name) => !safe.has(name)) ?? null;
}

/** OPA's unsafe-variable error for `name`, with its future-keyword hint. */
function unsafeError(name) {
  const hint = name === 'and' || name === 'or'
    ? ` (hint: \`import future.keywords.${name}\` to import a future keyword)`
    : '';
  return regoError(CODES.unsafeVar, `var ${name} is unsafe${hint}`);
}

/** The safety check: every rule (else chains included), then the query. */
function checkSafety(program) {
  for (const mod of program.modules) {
    const ctx = { program, roots: importRoots(mod) };
    for (const rule of mod.rules) {
      const initial = new Set();
      if (rule.args !== null) {
        for (const arg of rule.args) {
          for (const name of safetyPatternVars(arg)) if (!isRootName(name)) initial.add(name);
        }
      }
      let unsafe = firstUnsafeInRule(rule, initial, ctx, true);
      for (let next = rule.else; unsafe === null && next !== null; next = next.else) {
        unsafe = firstUnsafeInRule(next, initial, ctx, false);
      }
      if (unsafe !== null) throw unsafeError(unsafe);
    }
  }
  const ctx = { program, roots: new Set() };
  const safe = safetyFixedPoint(new Set(), (known) => safetyBodyBinders(program.query, known, ctx));
  const unsafe = program.query
    .flatMap((literal) => safetyLiteralUses(literal, safe, ctx))
    .find((name) => !safe.has(name));
  if (unsafe !== undefined) throw unsafeError(unsafe);
}
