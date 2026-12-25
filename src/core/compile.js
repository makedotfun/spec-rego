// The compile pipeline (DESIGN.md "Compile stages"): a program, {modules, query, tree}, goes through each stage of
// STAGES in order. A stage is the registry's `stage` entry of that name; a stage no landed leaf has registered is
// skipped, so the seed compiles with the stages its landed leaves bring and no other. A stage reads the program and
// may rewrite it in place (the rule tree, resolved names, reordered bodies); a stage that finds errors throws one
// RegoError holding all it found, in OPA's order, and the stages after it never run, as OPA's compiler stops at the
// first stage that fails.

import { holdRefusal } from './begin.js';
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

/**
 * The program of the parsed `modules` (Module nodes, in the order given) and `query` (a body), compiled. A refusal OPA
 * comes to only with or after its checks against the base document is thrown when the query begins (core/begin.js).
 * The program takes the modules over and leaves `modules` empty: the checks that need the data read them from the
 * program, in OPA's order, and none is made on the caller's list before them.
 */
export function compileProgram(modules, query) {
  const program = { modules: modules.splice(0), query, tree: null };
  placeModules(program.modules);
  for (const load of loaders) load(program);
  // A rule kind may need the parsed program readied before any stage judges it (the
  // complete leaf's ground non-string query segments); most register no such step.
  const complete = ruleOf('complete');
  if (complete !== null && typeof complete === 'object' && typeof complete.prepare === 'function') {
    complete.prepare(program);
  }
  try {
    for (const step of compileSteps()) step(program);
  } catch (error) {
    if (!holdRefusal(program, error)) throw error;
  }
  return program;
}
