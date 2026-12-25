// L095-annotations: METADATA comment blocks, as OPA v1.23.0 reads them when it loads a module and gathers them when
// it compiles (SetAnnotationSet). The blocks are read by the core's reader (core/annotation-blocks/blocks.js, its
// YAML and its fields beside it), which gathers them too; this leaf hands the reader the lexer and the parser and
// says when its errors come: a block OPA refuses is its module's `rego_parse_error` before any compile stage runs, a
// block redeclared is a `rego_type_error` in the place OPA's own stages give it. A schema an annotation names by a
// ref (`schema.input`) is kept as its names: with no schema supplied (opa eval without --schema) OPA's type checker
// asks nothing of it.
//
// Which error a program with a redeclared annotation is refused by: OPA v1.23.0 finds the annotation in its stage
// SetAnnotationSet, after it has read the imports and rewritten the locals and before anything else: what those
// stages end the compile for (a local declared twice, a call as an argument) comes first, what they only note and go
// on from (an import or a name that shadows, a declared variable nothing uses) is sorted with the annotation by its
// place, and whatever a later stage or the query would be refused for never comes up. This tree's stages are cut
// otherwise, so the question is asked of them ahead of the compile: every step is run over a copy of the modules, and
// each error is told by its message as one OPA finds before the annotation or not. OPA sorts what it found by place,
// so the first error is the one the shortest beginning of the modules already has.

import { gatherAnnotations } from '../core/annotation-blocks/blocks.js';
import { beforeStages, compileSteps } from '../core/compile.js';
import { CODES } from '../core/errors.js';
import { defineStage } from '../core/registry.js';
import { copyOf } from '../core/respell.js';
import { compareStrings } from '../core/value.js';
import { tokenize } from '../lexer/lexer.js';
import { parseQuery } from '../parser/parser.js';

const ENDS = /^(var .+ (declared|assigned|referenced) above|var .+ assigned before|arg .+ redeclared|args must not shadow .+|rule arguments cannot contain calls|cannot assign .+|called function .+ shadowed|var .+ is undeclared)$/;
const NOTED = /^(import must not shadow .+|(rules|variables) must not shadow .+|declared var .+ unused)$/;

// The errors the steps of a compile find in `modules`, with no annotation and no query, each step run whatever the one
// before it said.
function errorsIn(modules) {
  const program = { modules: copyOf(modules.map((module) => ({ ...module, comments: [] }))), query: [], tree: null };
  const found = [];
  for (const step of compileSteps()) {
    try {
      step(program);
    } catch (error) {
      found.push(error);
    }
  }
  return found;
}

const isFirst = (error, messages) => error?.code === CODES.parse || (error?.code === CODES.compile && messages.test(error.message));

const fileOf = (index) => `module-${index}.rego`;

// The modules as far as they stand before the annotation `at`: no rule on a later row, no later module.
function before(modules, at) {
  return modules.map((module, index) => {
    const order = compareStrings(fileOf(index), fileOf(at.module));
    if (order < 0) return module;
    if (order > 0) return { ...module, imports: [], rules: [] };
    return { ...module, imports: at.rule === null ? [] : module.imports, rules: module.rules.filter((rule) => rule.line < at.row) };
  });
}

// The places the modules may be cut at, in order: past each module's imports, then past each of its rules.
function cuts(modules) {
  const order = modules.map((_, index) => index).sort((a, b) => compareStrings(fileOf(a), fileOf(b)));
  return order.flatMap((module) => [0, ...modules[module].rules.map((rule) => rule.line + 1)].map((row) => ({ module, row, rule: true })));
}

// firstError(modules, refusal, at): the error OPA reports: `refusal`, of the annotation `at`, or one that comes before it.
function firstError(modules, refusal, at) {
  const early = (found) => found.find((error) => isFirst(error, ENDS) || isFirst(error, NOTED));
  const errors = errorsIn(modules);
  if (early(errors) === undefined) return refusal;
  const ends = errors.some((error) => isFirst(error, ENDS));
  if (!ends && early(errorsIn(before(modules, at))) === undefined) return refusal;
  const places = cuts(modules);
  let [low, high] = [0, places.length - 1];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (early(errorsIn(before(modules, places[middle]))) === undefined) low = middle + 1;
    else high = middle;
  }
  return early(errorsIn(before(modules, places[low]))) ?? early(errors);
}

const SYNTAX = { tokenize, parseQuery };

/**
 * parseAnnotations(program): the `annotations` stage. Gathers every module's METADATA blocks and leaves them on the
 * program as `program.annotations`, the set of core/annotation-blocks/blocks.js gatherAnnotations. An annotation is its
 * fields (scope, title, description, entrypoint, organizations, relatedResources, authors, schemas, custom, labels),
 * its `row`, its `module`, its `rule` and its `path`.
 */
export function parseAnnotations(program) {
  program.annotations = gatherAnnotations(program, SYNTAX);
}

// The refusals of the blocks before any stage runs: a program with a block redeclared never compiles, and what it is
// refused by is settled here.
beforeStages((program) => {
  try {
    gatherAnnotations(program, SYNTAX);
  } catch (error) {
    throw error.annotation === undefined ? error : firstError(program.modules, error, error.annotation);
  }
});
defineStage('annotations', parseAnnotations);
