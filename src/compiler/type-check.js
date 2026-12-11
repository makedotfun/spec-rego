// L035-type-check: The type checker: arguments against builtin declarations, rule and function result types,
// undefined functions, rego_type_error. Its row is in DESIGN.md "Leaves".
//
// Three stages in OPA's order: `functions` (a call of an undefined function, a call of the
// wrong arity), `safety` (the modules' unsafe variables, judged with OPA's reordering so
// a variable a later literal produces is safe), and `types` (every body type-checked
// against the catalogue's declarations and the rules' inferred types, in the safety order
// OPA's checker reads, errors in OPA's order). The query is judged after the modules, as
// OPA compiles them first: its functions, then its safety, then its types.
//
// The modules stage this leaf lands over runs its own face-evidence call, ref and safety
// checks inside itself, before any of these: where its refusal is one this checker would
// make differently (an error OPA's order puts elsewhere, a message OPA writes otherwise,
// or a program OPA accepts), the review below answers with this checker's verdict, as the
// assign leaf's review does for the locals stage. Conflicting rules are OPA's earlier
// stage and stand; a recursion stands over the types stage, but not over the functions or
// safety stages, which OPA runs first.

import { onStageError } from '../core/compile.js';
import { CODES, compileErrors } from '../core/errors.js';
import { defineStage } from '../core/registry.js';
import { checkTypesProgram } from './type-check/check.js';
import { sortedModules } from './type-check/seq.js';
import { checkFunctionsProgram } from './type-check/functions.js';
import { unsafeModuleVars, unsafeQueryVars } from './type-check/safety.js';
import { argCallErrors, negatedAssignErrors, referencedAboveErrors } from './type-check/declarations.js';

/** checkFunctions(program): the `functions` stage: every call of an undefined function reported. */
export function checkFunctions(program) {
  const callErrors = argCallErrors(program);
  if (callErrors.length > 0) throw compileErrors(callErrors);
  const aboveErrors = referencedAboveErrors(program);
  if (aboveErrors.length > 0) throw compileErrors(aboveErrors);
  const assignErrors = negatedAssignErrors(program, 'rules');
  if (assignErrors.length > 0) throw compileErrors(assignErrors);
  const errors = checkFunctionsProgram(program, 'rules');
  if (errors.length > 0) throw compileErrors(errors);
}

/** checkSafety(program): the `safety` stage: the modules' unsafe variables reported. */
export function checkSafety(program) {
  const errors = unsafeModuleVars(program, sortedModules(program));
  if (errors.length > 0) throw compileErrors(errors);
}

/** checkTypes(program): the `types` stage: every body type-checked. */
export function checkTypes(program) {
  const ruleErrors = checkTypesProgram(program, 'rules');
  if (ruleErrors.length > 0) throw compileErrors(ruleErrors);
  const assignErrors = negatedAssignErrors(program, 'query');
  if (assignErrors.length > 0) throw compileErrors(assignErrors);
  const functionErrors = checkFunctionsProgram(program, 'query');
  if (functionErrors.length > 0) throw compileErrors(functionErrors);
  const unsafeErrors = unsafeQueryVars(program);
  if (unsafeErrors.length > 0) throw compileErrors(unsafeErrors);
  const queryErrors = checkTypesProgram(program, 'query');
  if (queryErrors.length > 0) throw compileErrors(queryErrors);
}

defineStage('functions', checkFunctions);
defineStage('safety', checkSafety);
defineStage('types', checkTypes);

function throwIfErrors(errors) {
  if (errors.length > 0) throw compileErrors(errors);
}

function isDeclarationsRefusal(error) {
  return typeof error.message === 'string' &&
    (error.message.includes('referenced above') || error.message.includes('assigned above') ||
      error.message.includes('declared above') || error.message.startsWith('declared var') || error.message.includes('shadow'));
}

function reviewQuery(program) {
  throwIfErrors(negatedAssignErrors(program, 'query'));
  throwIfErrors(checkFunctionsProgram(program, 'query'));
  throwIfErrors(unsafeQueryVars(program));
  throwIfErrors(checkTypesProgram(program, 'query'));
}

function reviewModulesError(error, program) {
  const code = error?.code;
  // An assign inside a negated expression is OPA's refusal before conflicts, functions,
  // safety and types; the declarations stage's refusals still precede it.
  if (!isDeclarationsRefusal(error)) {
    throwIfErrors(argCallErrors(program));
    throwIfErrors(referencedAboveErrors(program));
    throwIfErrors(negatedAssignErrors(program, 'rules'));
  }
  if (code !== CODES.type && code !== CODES.unsafeVar && code !== CODES.recursion) return false;
  if (typeof error.message === 'string' && error.message.startsWith('conflicting rules')) return false;
  throwIfErrors(checkFunctionsProgram(program, 'rules'));
  throwIfErrors(unsafeModuleVars(program, sortedModules(program)));
  if (code === CODES.recursion) {
    // A may-be recursion through a variable segment stands only if the segment's type
    // could reach the rule; where the types refuse the ref, OPA reports that instead.
    if (typeof error.message === 'string' && error.message.includes('may be recursive')) {
      throwIfErrors(checkTypesProgram(program, 'rules'));
    }
    return false;
  }
  throwIfErrors(checkTypesProgram(program, 'rules'));
  reviewQuery(program);
  return true;
}

onStageError((name, error, program) => {
  if (name !== 'modules' || program.tree === null) return false;
  return reviewModulesError(error, program);
});
