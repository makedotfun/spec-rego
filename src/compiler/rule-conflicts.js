// L034-rule-conflicts: rule conflicts at compile time, the `conflicts` stage (DESIGN.md "Compile stages"): rule kinds
// mixed on one path, several defaults, arities that differ, rules and packages inside a ground rule's extent and
// functions inside a rule's dynamic extent, each a rego_type_error with OPA v1.23.0's message.

import { onStageError } from '../core/compile.js';
import { CODES, compileErrors } from '../core/errors.js';
import { defineStage } from '../core/registry.js';
import { findRuleConflicts } from './rule-conflicts/check.js';

/** checkRuleConflicts(program): the `conflicts` stage: throws the RegoError of every rule conflict, if any. */
export function checkRuleConflicts(program) {
  const errors = findRuleConflicts(program.modules);
  if (errors.length > 0) throw compileErrors(errors);
}

defineStage('conflicts', checkRuleConflicts);

// The modules stage checks undefined functions, unsafe variables, recursion and types, which OPA looks for only once
// its rules raise no conflict, and its own guess at a conflict. A conflict OPA finds is the refusal, in OPA's words;
// a guess of a conflict that OPA does not find is none of OPA's.
const LATER = new Set([CODES.type, CODES.unsafeVar, CODES.recursion]);

const guessedConflict = (error) => error.code === CODES.type
  && error.errors.every((e) => e.message.startsWith('conflicting rules '));

onStageError((name, error, program) => {
  if (name !== 'modules' || program.tree === null || !LATER.has(error?.code)) return false;
  const errors = findRuleConflicts(program.modules);
  if (errors.length === 0) return guessedConflict(error);
  const mine = compileErrors(errors);
  Object.assign(error, { code: mine.code, message: mine.message, errors: mine.errors });
  return false;
});
