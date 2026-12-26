// L096-metadata: rego.metadata.rule and rego.metadata.chain, as OPA v1.23.0's compiler answers them
// (rewriteRegoMetadataCalls): a call is no call at evaluation, it stands for a value fixed by the rule it is
// written in, so every such call inside a rule is put in place as that value (metadata/rewrite.js), and the
// type checker then judges the program as OPA's judges the rewritten one.
//
// rego.metadata.rule() is the first rule-scoped annotation of the rule, as an object of the fields that are set:
// scope, title, entrypoint, description, organizations, related_resources ({ref, description}), authors
// ({name, email}), schemas ({path, schema or definition}, paths as arrays of names), custom, labels; an object
// with no member when the rule has no annotation of its own. rego.metadata.chain() is an array of
// {path, annotations}: the rule's own annotations, the last written first (or the rule's path alone when it has
// none), then the document-scoped one of its path, its package's, and the subpackages-scoped ones along the
// package's path, the nearest first. A path is the names after `data`. An `else` branch has no annotations of
// its own. A call outside a rule (in the query) has no rule to speak of and is refused in OPA's words.
//
// OPA rewrites the calls before it checks arities and types, so the arity the catalogue gives these builtins is
// no error of OPA's (`rego.metadata.rule(1)` is `1 = {}`): the stage that refuses it is told so, and once the calls
// are in place the safety check (where a call had an operand) and the type checker run again over the program, their
// errors standing as OPA's (`expression is unsafe`; `match error`; `undefined ref` for a ref past the value:
// `data.t.p[1]` of a chain of one).
//
// The leaf reads the METADATA blocks by itself (core/annotation-blocks), so it stands on any head: with no
// `annotations` stage, or with one that leaves whatever it likes on the program.

import { gatherAnnotations, pathKey, rulePath } from '../core/annotation-blocks/blocks.js';
import { afterStages, onStageError } from '../core/compile.js';
import { CODES, RegoError, compileErrors, regoError } from '../core/errors.js';
import { builtinError } from '../core/operands.js';
import { defineBuiltin, STAGES, stageOf } from '../core/registry.js';
import { textOf } from '../core/text.js';
import { EMPTY_OBJECT, isString, objectOf } from '../core/value.js';
import { tokenize } from '../lexer/lexer.js';
import { parseQuery } from '../parser/parser.js';
import { asJudged, inFileOrder, restated } from './metadata/judged.js';
import { CHAIN, RULE, Settler, hiddenCalls, holdsCall } from './metadata/rewrite.js';

const filled = (pairs) => objectOf(pairs.filter(([, value]) => value !== '' && value !== false && value !== null && value?.length !== 0));
const authorOf = ({ name, email }) => filled([['name', name], ['email', email]]);
const resourceOf = ({ ref, description }) => filled([['ref', ref], ['description', description]]);
const schemaOf = ({ path, schema, definition }) => filled([['path', path], ['schema', schema ?? null], ['definition', definition ?? null]]);
const mapOf = (pairs) => (pairs === null || pairs.length === 0 ? null : objectOf(pairs));

// An annotation as the object OPA's toTerm makes of it; a value it cannot make is its rego_compile_error.
function annotationValue(annotation) {
  if (annotation.fault) throw regoError(CODES.compile, annotation.fault);
  return filled([
    ['scope', annotation.scope],
    ['title', annotation.title],
    ['entrypoint', annotation.entrypoint],
    ['description', annotation.description],
    ['organizations', annotation.organizations],
    ['related_resources', annotation.relatedResources.map(resourceOf)],
    ['authors', annotation.authors.map(authorOf)],
    ['schemas', annotation.schemas.map(schemaOf)],
    ['custom', mapOf(annotation.custom)],
    ['labels', mapOf(annotation.labels)],
  ]);
}

// A path as OPA's Ref.toArray writes it: a name that is no string as its text (`p[1]` is ["p", "1"]).
const shown = (names) => names.map((name) => (isString(name) ? name : textOf(name)));
const link = (annotation) => objectOf([['path', shown(annotation.path)], ['annotations', annotationValue(annotation)]]);

// The chain of a rule whose own rule-scoped annotations are `own`: those, the last written first (or the rule's path
// alone when it has none), the document-scoped annotation of its path, its package's, and the subpackages-scoped
// ones along the package's path, the nearest first.
function chainValue(set, own, path, module) {
  const pkg = module.package.path.map((segment) => segment.value);
  const first = own.length === 0 ? [objectOf([['path', shown(path)]])] : [...own].sort((a, b) => b.row - a.row).map(link);
  const wider = [set.paths.get(pathKey(path)), set.packages.get(pathKey(pkg))];
  for (let size = pkg.length; size > 0; size--) wider.push(set.paths.get(pathKey(pkg.slice(0, size))));
  return [...first, ...wider.filter(Boolean).map(link)];
}

const SYNTAX = { tokenize, parseQuery };
const settled = new WeakMap();

const undefinedFunctions = (names) => compileErrors(names.map((name) => ({ code: CODES.type, message: `undefined function ${name}` })));

// The calls of each branch of `rule` (a rule and its `else` chain) put in place; the variables left with no value go
// into `unbound`.
function settleRule(rule, module, set, unbound) {
  const path = rulePath(rule, module);
  for (let branch = rule, own = set.rules.get(rule) ?? []; branch; branch = branch.else, own = []) {
    const first = [...own].sort((a, b) => a.row - b.row)[0];
    const settler = new Settler({
      [CHAIN]: () => chainValue(set, own, path, module),
      [RULE]: () => (first === undefined ? EMPTY_OBJECT : annotationValue(first)),
    }, unbound);
    settler.branch(branch);
  }
}

const holdsCalls = (program) => program.modules.some((module) => module.rules.some(holdsCall));

// Puts every call in place once, and answers whether there was any.
function settle(program) {
  if (settled.has(program) || !holdsCalls(program)) return false;
  const set = gatherAnnotations(program, SYNTAX);
  const rules = inFileOrder(program.modules).flatMap((module) => module.rules.map((rule) => ({ rule, module })));
  const hidden = rules.flatMap(({ rule }) => hiddenCalls(rule));
  if (hidden.length > 0) throw undefinedFunctions(hidden);
  const unbound = new Map();
  for (const { rule, module } of rules.filter((entry) => holdsCall(entry.rule))) settleRule(rule, module, set, unbound);
  settled.set(program, unbound);
  return true;
}

// The stage `name` over the program with its calls in place: its errors throw.
function judge(name, program) {
  const check = () => {
    try {
      stageOf(name)?.(program);
    } catch (error) {
      throw error instanceof RegoError ? restated(error, program.modules, settled.get(program)) : error;
    }
  };
  if (name === 'types') asJudged(program.modules, check);
  else check();
}

// The checks OPA makes once the calls are in place, up to the stage `last`: the safety of the rules, which only a call
// with an operand can break, then the types.
function judgeAll(program, last) {
  if (settled.get(program).size > 0 && STAGES.indexOf(last) > STAGES.indexOf('safety')) judge('safety', program);
  judge(last, program);
}

// The modules' own errors, in the order of OPA's stages, where the core refuses the program for its query.
function modulesFirst(program) {
  const modules = { ...program, query: [] };
  for (const name of ['locals', 'declarations']) stageOf(name)?.(modules);
  if (!settle(program)) return;
  for (const name of ['conflicts', 'functions']) stageOf(name)?.(modules);
  judgeAll(program, 'types');
}

const ARITY = new RegExp(`^(${RULE}|${CHAIN}): arity mismatch$`.replaceAll('.', '\\.'));
const arityOnly = (error) => (error?.errors ?? []).length > 0 && error.errors.every((e) => e.code === CODES.type && ARITY.test(e.message));

const typeErrors = (error) => (error?.errors ?? []).length > 0
  && error.errors.every((e) => e.code === CODES.type && !/^(conflicting rules|multiple default rules) /.test(e.message));

// A stage that fails over a program with calls not yet in place. Before the place OPA puts them, an arity of a metadata
// call is no error (OPA has not checked it yet), and where the core's `modules` stage refuses the program by its types
// (the query's ref into a rule's value), OPA would have compiled the modules, their calls in place, before the query:
// the modules' own errors over the values, if any, stand first. After it, the calls are put in place and the stage
// runs again, its errors (OPA's over the rewritten program) standing.
onStageError((stage, error, program) => {
  if (STAGES.indexOf(stage) < STAGES.indexOf('annotations')) {
    if (arityOnly(error)) return true;
    if (stage === 'modules' && typeErrors(error) && holdsCalls(program)) modulesFirst(program);
    return false;
  }
  if (settled.has(program)) judge(stage, program);
  else if (settle(program)) judgeAll(program, stage);
  return settled.has(program);
});

afterStages((program) => {
  if (settle(program)) judgeAll(program, 'types');
});

const outside = (name) => () => {
  throw builtinError(name, `the ${name} function must only be called within the scope of a rule`);
};

defineBuiltin(CHAIN, { fn: outside(CHAIN) });
defineBuiltin(RULE, { fn: outside(RULE) });
