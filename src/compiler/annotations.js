// L095-annotations: METADATA comment blocks: their YAML, scopes and placement, the annotation errors. Its row is in
// DESIGN.md "Leaves".
//
// What OPA v1.23.0 does with a block, and where this program does it:
// - the parser reads each block into annotations (v1/ast/parser.go) and attaches each to the statement below it
//   (annotations.go): a YAML or field error, a scope that does not fit its statement, an `entrypoint` outside
//   document and package scope are all rego_parse_error, raised for every module before the compiler runs. Only the
//   code of a parse error is compared; `prepare` makes these errors come before the compile errors of the stages
//   that run earlier here (imports, modules, locals, declarations), as OPA's parse comes before its compile;
// - the preparation step also builds the annotation set (SetAnnotationSet): a package, document or subpackages
//   block declared twice for one path is a rego_type_error `<scope> annotation redeclared: <file>:<row>`, the file
//   `module-<i>.rego` and the row the first comment's. The set is left in `program.annotationSet`, and once
//   L096-metadata has landed the calls of its builtins are replaced by the values the set holds for their rules.
// The YAML is read by the port of yaml.v3 in annotations/yaml-*.js, the fields by annotations/record.js.
// Adapted from OPA v1.23.0 (Apache-2.0, Copyright The OPA Authors) and Go (BSD-3-Clause, Copyright The Go Authors).

import { CODES, compileErrors, regoError } from '../core/errors.js';
import { clone, walk } from '../core/ast-walk.js';
import { afterStages, onStageError } from '../core/compile.js';
import { landedBuiltin } from '../core/landed.js';
import { defineStage, stageOf } from '../core/registry.js';
import { metadataBlocks, refuses, statements } from './annotations/placement.js';
import { readAnnotations } from './annotations/record.js';
import { hasMetadataCalls, reviewOutputs, rewriteMetadataCalls } from './annotations/rewrite.js';
import { checkSchemaPaths } from './annotations/schemas.js';
import { buildSet, packagePath, rulePath } from './annotations/set.js';

// The blocks of every module, attached, in OPA's module order; or the number of parse errors there are.
function readModules(program) {
  const blocks = [];
  let refused = 0;
  program.modules.forEach((mod, index) => {
    const found = metadataBlocks(mod.comments);
    if (found.length === 0) return;
    const rows = statements(mod);
    for (const block of found) {
      const record = block.blank ? null : readAnnotations(block.yaml);
      if (record === null) {
        refused += 1;
        continue;
      }
      const node = rows.find((s) => s.row > block.line) ?? null;
      const a = { ...record, file: `module-${index}.rego`, row: block.line, node, path: [] };
      if (refuses(a)) refused += 1;
      else {
        a.path = a.node.kind === 'rule' ? rulePath(mod, a.node.rule) : packagePath(mod);
        blocks.push(a);
      }
    }
  });
  return { blocks, refused };
}

// SetAnnotationSet precedes rule conflicts in OPA. Here modules checks conflicts and arity
// during resolution, before the annotations stage, and other error reviews may themselves throw.
function prepare(program) {
  const { blocks, refused } = readModules(program);
  if (refused > 0) throw regoError(CODES.parse, 'invalid METADATA block');
  const rank = new Map(program.modules.map((_, i) => `module-${i}.rego`).sort().map((name, r) => [name, r]));
  const order = blocks.slice().sort((a, b) => rank.get(a.file) - rank.get(b.file));
  const { errors, set } = buildSet(order, program.modules);
  set.errors = errors;
  set.hasSchemas = blocks.some((a) => a.schemas.length > 0);
  program.annotationSet = set;
  // A failed schema load is a module type error. Keep it pending through
  // the earlier module stages. OPA never compiles a query in this case.
  try {
    checkSchemaPaths(program);
  } catch (error) {
    if (error.code !== CODES.type || !error.at) throw error;
    set.schemaError = error;
    program.query = [];
  }
}

/** The annotations stage runs the value rewrite on resolved targets only. */
export function parseAnnotations(program) {
  if (program.annotationSet === undefined) prepare(program);
  const { errors } = program.annotationSet;
  if (errors.length) throw Object.assign(compileErrors(errors), { at: errors[0] });
  if (landedBuiltin('rego.metadata.rule') !== undefined) rewriteMetadataCalls(program);
  if (program.tree && program.annotationSet.unbound) checkOutputs(program);
}

// The safety stage skips defaults and can be preempted by a query call
// error. Check module expressions with a missing generated result first,
// including comprehensions inside default values.
function checkOutputs(program) {
  const modules = { ...program, query: [] };
  stageOf('conflicts')?.(modules);
  stageOf('functions')?.(modules);
  modules.modules = program.modules.map((mod) => ({
    ...mod, rules: mod.rules.map((r) => r.default ? { ...r, default: false } : r),
  }));
  try {
    stageOf('safety')?.(modules);
  } catch (error) {
    if (error.code === CODES.unsafeVar) reviewOutputs(error);
    throw error;
  }
}

// Type diagnostics are sorted by module and rule. A rule's schema is
// checked before its body, but an earlier rule can still have the first error.
function reportSchema(program, compareTypes = false) {
  const schema = program.annotationSet?.schemaError;
  if (!schema) return;
  if (!compareTypes) throw schema;
  const { file, row } = schema.at;
  const earlier = program.modules.map((mod, i) => {
    const name = `module-${i}.rego`;
    return { ...mod, rules: mod.rules.filter((r) => name < file || (name === file && r.line < row)) };
  });
  if (earlier.some((mod) => mod.rules.length)) stageOf('types')?.({ ...program, modules: earlier });
  throw schema;
}

// Unused declarations are recoverable in OPA. Compiler.sortErrors orders them against
// annotation diagnostics by file and source position. The locals stage only exports the
// name, so recover the enclosing rule from the declaration, never from an occurrence.
function declarationSite(modules, name) {
  for (const mod of modules) {
    for (const rule of mod.rules) {
      let found = false;
      walk([rule], (node) => {
        const vars = node.kind === 'Every' ? [node.key, node.value] : node.kind === 'Some' ? node.vars : [];
        if (vars.some((v) => v?.text === name)) found = true;
      });
      if (found) return { file: `module-${rule.module}.rego`, row: rule.line };
    }
  }
  return null;
}

// The modules stage checks calls before locals and before the annotation
// rewrite. Let the full checks see the rewritten program instead.
function reviewModules(error, program, set) {
  if (set.errors.length && error.code !== CODES.compile) throw compileErrors(set.errors);
  if (error.code !== CODES.type && error.code !== CODES.unsafeVar) return false;
  if (!stageOf('types') || !stageOf('safety')) return false;
  return !!set.schemaError || (landedBuiltin('rego.metadata.rule') !== undefined && hasMetadataCalls(program.modules));
}

function reviewStage(stage, error, program) {
  const set = program.annotationSet;
  if (!set || error.code === CODES.parse) return false;
  if (stage === 'safety' && error.code === CODES.unsafeVar) reviewOutputs(error);
  if (stage === 'modules') return reviewModules(error, program, set);
  if (stage === 'types') reportSchema(program, true);
  if (stage !== 'locals') return false;
  const unused = /^declared var (.+) unused$/.exec(error.message);
  if (!unused) return false;
  const site = declarationSite(program.modules, unused[1]);
  try {
    // Declarations can still recover or replace the locals error. Leave all
    // operands intact for that review, including discarded comprehensions.
    if (set.errors.length || hasMetadataCalls(program.modules)) {
      parseAnnotations({ modules: clone(program.modules), query: [] });
    }
    reportSchema(program);
  } catch (other) {
    const at = other.at;
    if (!site || !at || at.file < site.file || (at.file === site.file && at.row <= site.row)) throw other;
  }
  return false;
}

parseAnnotations.prepare = prepare;
onStageError(reviewStage, { first: true });
defineStage('annotations', parseAnnotations);
// OPA expands inner calls before their enclosing expression. Restore that
// execution order after diagnostics, then schedule dependent calls for safety.
afterStages((program) => {
  reportSchema(program);
  const lifts = program.annotationSet?.lifts;
  if (!lifts?.length) return;
  for (const { body, outer, support } of lifts) {
    const start = body.indexOf(outer);
    const last = body.indexOf(support.at(-1));
    if (start >= 0 && last > start) body.splice(last, 0, ...body.splice(start, 1));
  }
  stageOf('safety')?.({ ...program, query: [] });
});
