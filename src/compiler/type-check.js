// L035-type-check: The type checker: arguments against builtin declarations, rule and function result types,
// undefined functions, rego_type_error. Its row is in DESIGN.md "Leaves". It registers the `functions` and
// `types` compile stages (DESIGN.md "Compile stages") and a review of the modules stage's failures: OPA runs
// its functions pass before its types pass, and its types pass in traversal order, while the modules stage
// reports its families in its own order — so a modules-stage type error can hide an undefined function, an
// arity error, or a module inference error that OPA reports first. The review puts the right error first.

import { CODES, RegoError } from '../core/errors.js';
import { onStageError } from '../core/compile.js';
import { defineStage } from '../core/registry.js';
import { checkCalls } from './modules/calls.js';
import { checkFunctions, checkTypes, moduleErrors, moduleUndefinedFunctions } from './type-check/check.js';
import { buildTable, sortedModules } from './type-check/infer.js';

export { checkFunctions, checkTypes };

defineStage('functions', checkFunctions);
defineStage('types', checkTypes);

// OPA's functions pass runs before its types pass, and its types pass reports in traversal order. When the
// modules stage fails with a type error, an undefined function it missed is what OPA reports first, so the
// review replaces the error with the full undefined-function list; an arity error is also a functions-pass
// error, so it stands; otherwise a module error (a type error or an undefined reference) is what OPA
// reports first, so the review swallows the modules error and the types stage reports it. Any failure of
// the review itself leaves the error alone.
onStageError((name, error, program) => {
  if (name !== 'modules') return undefined;
  if (!(error instanceof RegoError)) return undefined;
  if (!error.errors.every((e) => e.code === CODES.type)) return undefined;
  if (program.tree === null || program.tree === undefined) return undefined;
  try {
    const undefinedFunctions = moduleUndefinedFunctions(program);
    // Replace the modules error with the full undefined-function list when OPA reports an
    // undefined function first: when the modules error itself starts with one (a later locals
    // review would otherwise pre-empt it with a shadowed/unused-var error — OPA probes p6/p13),
    // or when the modules stage missed one (a head position, or a variable-segment call). When
    // the modules error starts with another error — an arity error in an earlier rule — its error
    // stands (OPA probe p6:45: `count: arity mismatch` beats an undefined function in a later
    // rule).
    const reported = new Set(error.errors
      .filter((e) => e.message.startsWith('undefined function '))
      .map((e) => e.message));
    const firstIsUndefFn = error.errors[0]?.message.startsWith('undefined function ') ?? false;
    if (undefinedFunctions.length > 0 &&
      (firstIsUndefFn || undefinedFunctions.some((e) => !reported.has(e.message)))) {
      throw new RegoError(undefinedFunctions);
    }
    const targets = [];
    checkCalls(sortedModules(program.modules), program.tree, [], targets, 'targets');
    if (targets.length > 0) return undefined;
    const table = buildTable(program);
    return moduleErrors(program, table).length > 0;
  } catch (err) {
    if (err instanceof RegoError) throw err;
    return undefined;
  }
});
