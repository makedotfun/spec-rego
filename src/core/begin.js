// Between the compile of a program and the evaluation of its query (DESIGN.md "Compile stages"). OPA's compiler knows
// the base document: the stage that checks the rules against each other checks them against the base document too, and
// the safety, recursion and type checks come after it. Here the compile ends before the data is read. So a refusal by
// that stage or a later one is held with its program, and is thrown when the query begins, unless a check against the
// data finds an error OPA reports before it.

import { CODES, RegoError } from './errors.js';

const LATER = new Set([CODES.type, CODES.unsafeVar, CODES.recursion]);
// The type error of a check that comes before: a `with` target's.
const EARLIER = /^with keyword /;

const checks = [];
const held = new WeakMap();

/**
 * Registers `check(program, data, refusal)`, run before the query is evaluated: it throws what OPA refuses knowing the
 * data. `refusal` is the error held back, or undefined: a check that would report a later one leaves it to stand.
 */
export function beforeQuery(check) {
  checks.push(check);
}

/** Keeps `error`, the refusal of `program`, until its query begins; false when it stands at once. */
export function holdRefusal(program, error) {
  const later = error instanceof RegoError && LATER.has(error.code) && !EARLIER.test(error.message);
  if (!later || checks.length === 0 || program.tree === null || program.query.length === 0) return false;
  held.set(program, error);
  return true;
}

/** The query of `program` begins over the base document `data`: the checks, then the refusal held back for them. */
export function beginQuery(program, data) {
  const refusal = held.get(program);
  for (const check of checks) check(program, data, refusal);
  if (refusal !== undefined) throw refusal;
}
