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
import { checkTypesProgram, checkTypesProgramSeq } from './type-check/check-program.js';
import { sortedModules } from './type-check/seq.js';
import { checkFunctionsProgram, checkFunctionsProgramSeq } from './type-check/functions.js';
import { unsafeModuleVarsSeq, unsafeQueryVars } from './type-check/safety.js';
import {
  argCallErrorsSeq, declarationErrors, declarationErrorsSeq, negatedAssignErrors,
  negatedAssignErrorsSeq,
} from './type-check/declarations.js';
import { unusedVarErrors, unusedVarErrorsPositioned } from './type-check/unused.js';

// OPA reports the unused declarations merged by source position into whichever stage's
// errors stand: the stages gate each other, but the unused declarations are always
// reported, in position order among them.
function withUnused(program, stageErrorsSeq) {
  const unused = unusedVarErrorsPositioned(program, 'rules');
  if (unused.length === 0) return stageErrorsSeq.map(({ code, message }) => ({ code, message }));
  const tagged = [
    ...stageErrorsSeq.map((e, i) => ({ ...e, tie: i })),
    ...unused.map((e, i) => ({ ...e, tie: stageErrorsSeq.length + i })),
  ];
  return tagged
    .sort((a, b) => a.seq - b.seq || a.tie - b.tie)
    .map(({ code, message }) => ({ code, message }));
}

function throwStageErrors(program, stageErrorsSeq) {
  if (stageErrorsSeq.length === 0) return;
  throw compileErrors(withUnused(program, stageErrorsSeq));
}

/** checkFunctions(program): the `functions` stage: every call of an undefined function reported. */
export function checkFunctions(program) {
  throwStageErrors(program, argCallErrorsSeq(program));
  throwStageErrors(program, declarationErrorsSeq(program));
  throwStageErrors(program, negatedAssignErrorsSeq(program, 'rules'));
  throwStageErrors(program, checkFunctionsProgramSeq(program, 'rules'));
}

/** checkSafety(program): the `safety` stage: the modules' unsafe variables reported. */
export function checkSafety(program) {
  throwStageErrors(program, unsafeModuleVarsSeq(program, sortedModules(program)));
}

/** checkTypes(program): the `types` stage: every body type-checked. */
export function checkTypes(program) {
  throwStageErrors(program, checkTypesProgramSeq(program));
  throwIfErrors(unusedVarErrors(program, 'rules'));
  throwIfErrors(unusedVarErrors(program, 'query'));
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
  throwIfErrors(unusedVarErrors(program, 'query'));
  throwIfErrors(declarationErrors(program, 'query'));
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
    throwStageErrors(program, argCallErrorsSeq(program));
    throwStageErrors(program, declarationErrorsSeq(program, 'rules'));
    throwStageErrors(program, negatedAssignErrorsSeq(program, 'rules'));
  } else if (typeof error.message === 'string' && error.message.startsWith('variables must not shadow')) {
    // The modules stage raises shadowing ahead of its other locals errors; OPA
    // reports the locals stage's errors in source order, so an earlier cannot-assign
    // or referenced-above refusal stands first.
    throwStageErrors(program, declarationErrorsSeq(program, 'rules'));
  }
  const isUnused = typeof error.message === 'string' && error.message.startsWith('declared var');
  if (!isUnused && code !== CODES.type && code !== CODES.unsafeVar && code !== CODES.recursion) return false;
  if (typeof error.message === 'string' && error.message.startsWith('conflicting rules')) return false;
  throwStageErrors(program, checkFunctionsProgramSeq(program, 'rules'));
  throwStageErrors(program, unsafeModuleVarsSeq(program, sortedModules(program)));
  if (code === CODES.recursion) {
    // A may-be recursion through a variable segment stands only if the segment's type
    // could reach the rule; where the types refuse the ref, OPA reports that instead.
    if (typeof error.message === 'string' && error.message.includes('may be recursive')) {
      throwIfErrors(checkTypesProgram(program, 'rules'));
    }
    return false;
  }
  throwStageErrors(program, checkTypesProgramSeq(program));
  throwIfErrors(unusedVarErrors(program, 'rules'));
  reviewQuery(program);
  return true;
}

function reviewLocalsError(error, program) {
  const message = typeof error?.message === 'string' ? error.message : '';
  if (message.startsWith('declared var')) {
    // The locals stage reports an unused declaration before the functions, safety and
    // types stages run; OPA merges it by source position into the first failing
    // stage's errors.
    throwStageErrors(program, checkFunctionsProgramSeq(program, 'rules'));
    throwStageErrors(program, unsafeModuleVarsSeq(program, sortedModules(program)));
    throwStageErrors(program, checkTypesProgramSeq(program));
    throwIfErrors(unusedVarErrors(program, 'rules'));
    reviewQuery(program);
    return true;
  }
  if (message.startsWith('cannot assign to') || message.startsWith('variables must not shadow')) {
    // The locals stage's own refusals stand in source order with the referenced-above
    // refusals it does not make.
    throwStageErrors(program, declarationErrorsSeq(program));
  }
  return false;
}

onStageError((name, error, program) => {
  if (program.tree === null) return false;
  if (name === 'modules') return reviewModulesError(error, program);
  if (name === 'locals') return reviewLocalsError(error, program);
  return false;
});
