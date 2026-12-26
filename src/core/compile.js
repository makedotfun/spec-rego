// The compile pipeline (DESIGN.md "Compile stages"): a program, {modules, query, tree}, goes through each stage of
// STAGES in order. A stage is the registry's `stage` entry of that name; a stage no landed leaf has registered is
// skipped, so the seed compiles with the stages its landed leaves bring and no other. A stage reads the program and
// may rewrite it in place (the rule tree, resolved names, reordered bodies); a stage that finds errors throws one
// RegoError holding all it found, in OPA's order, and the stages after it never run, as OPA's compiler stops at the
// first stage that fails.

import { CODES, RegoError } from './errors.js';
import { ruleOf, STAGES, stageOf } from './registry.js';
import { takePackageRows } from './syntax.js';

export { STAGES };

const loaders = [];

/** Registers `load(program)`, run before any stage: what OPA refuses while it loads the modules, before it compiles. */
export function beforeStages(load) {
  loaders.push(load);
}

const reviews = [];

/**
 * Registers `review(name, error, program)`, asked when the stage `name` fails with `error`, before the error leaves
 * the compiler. A leaf whose checks OPA runs in an earlier stage than the one that failed throws its own error
 * there; a leaf that knows the refusal to be none of OPA's (the stage's check does not know a construct the leaf
 * brings) answers true, and the compiler goes on with the next stage. Otherwise the error stands.
 */
export function onStageError(review) {
  reviews.push(review);
}

const finishers = [];

/** Registers `finish(program)`, run once every stage has passed: a last rewrite of the compiled program. */
export function afterStages(finish) {
  finishers.push(finish);
}

// Each Module node told the row its package clause is on (`row`), which its text, begun there, does not say.
function placeModules(modules) {
  const rows = takePackageRows(modules.length);
  if (rows.length === modules.length) modules.forEach((module, i) => Object.assign(module, { row: rows[i] }));
}

// The stage `name` over `program`: an error no review takes back is thrown.
function runStage(name, program) {
  try {
    stageOf(name)(program);
  } catch (error) {
    if (!reviews.some((review) => review(name, error, program) === true)) throw error;
  }
}

/** The steps of a compile, in order, each a function of the program: its registered stages, then what follows them. */
export function compileSteps() {
  return [...STAGES.filter((name) => stageOf(name) !== undefined).map((name) => (program) => runStage(name, program)), ...finishers];
}

// The refusals of the `modules` stage that OPA's own stages up to its rule conflicts give, by their words.
const EARLY_TYPE_ERRORS = ['conflicting rules ', 'multiple default rules ', 'with keyword '];

// Whether OPA refuses a program with `error` only after its rule conflicts.
function isLate({ code, message }) {
  if (code === CODES.unsafeVar || code === CODES.recursion) return true;
  return code === CODES.type && !EARLY_TYPE_ERRORS.some((words) => message.startsWith(words));
}

// Runs the steps of a compile. OPA holds the rules against the base document in its `conflicts` stage, and the compiler
// here never sees that document: what OPA refuses after that is kept as the program's `refusal`, thrown once the data
// has been checked (eval/base-virtual/conflicts.js). A program with no query is never evaluated, so nothing is kept.
function runSteps(program) {
  const early = STAGES.slice(0, STAGES.indexOf('conflicts') + 1).filter((name) => stageOf(name) !== undefined).length;
  for (const [i, step] of compileSteps().entries()) {
    try {
      step(program);
    } catch (error) {
      if (!(error instanceof RegoError) || program.query.length === 0 || (i < early && !isLate(error))) throw error;
      program.refusal = error;
      return;
    }
  }
}

/** The program of the parsed `modules` (Module nodes, in the order given) and `query` (a body), compiled. */
export function compileProgram(modules, query) {
  const program = { modules, query, tree: null, refusal: null };
  placeModules(modules);
  for (const load of loaders) load(program);
  // A rule kind may need the parsed program readied before any stage judges it (the
  // complete leaf's ground non-string query segments); most register no such step.
  const complete = ruleOf('complete');
  if (complete !== null && typeof complete === 'object' && typeof complete.prepare === 'function') {
    complete.prepare(program);
  }
  runSteps(program);
  return program;
}
