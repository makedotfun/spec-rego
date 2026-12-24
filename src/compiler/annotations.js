// L095-annotations: METADATA comment blocks: their YAML, scopes and placement, the annotation errors (DESIGN.md
// "Compile stages"). OPA v1.23.0 reads each block as it parses a module (v1/ast/parser.go): the block's YAML through
// yaml.v3 into its rawAnnotation, OPA's checks of the fields, the statement the block attaches to and its scope there.
// Every refusal of those is a rego_parse_error. Then the compiler's SetAnnotationSet stage refuses a package, document
// or subpackages annotation declared twice for one path, a rego_type_error naming the first. The annotations read
// are kept on the program as `program.annotations`, each with its fields, `line` and the statement it is attached to.

import { onStageError } from '../core/compile.js';
import { CODES, compileErrors, regoError } from '../core/errors.js';
import { defineStage, STAGES } from '../core/registry.js';
import { metadataBlocks, readBlock } from './annotations/blocks.js';
import { statementsOf } from './annotations/rows.js';
import { attach, redeclarations } from './annotations/set.js';
import { YamlError } from './annotations/yaml-reader.js';

/** One block's annotation, or OPA's parse error for it. */
function annotationOf(block) {
  try {
    return readBlock(block);
  } catch (error) {
    if (error instanceof YamlError) throw regoError(CODES.parse, error.message);
    throw error;
  }
}

/** Every module's annotations, read and attached, [{annotation, module, index}]; throws OPA's parse error. */
function readModules(program) {
  const entries = [];
  program.modules.forEach((module, index) => {
    const blocks = metadataBlocks(module.comments ?? []);
    if (blocks.length === 0) return;
    const statements = statementsOf(module);
    for (const block of blocks) {
      const annotation = annotationOf(block);
      const refusal = attach(annotation, statements);
      if (refusal !== null) throw regoError(CODES.parse, refusal);
      entries.push({ annotation, module, index });
    }
  });
  return entries;
}

const fileOf = (entry) => `module-${entry.index}.rego`;
const byFile = (a, b) => {
  if (fileOf(a) === fileOf(b)) return 0;
  return fileOf(a) < fileOf(b) ? -1 : 1;
};

/** Throws the annotation set's type errors over `entries`, if any. */
function checkRedeclarations(entries) {
  const errors = redeclarations([...entries].sort(byFile));
  if (errors.length > 0) throw compileErrors(errors.map((message) => ({ code: CODES.type, message })));
}

// parseAnnotations(program): the `annotations` stage: each METADATA block read and attached to its rule, package or
// document.
export function parseAnnotations(program) {
  const entries = readModules(program);
  checkRedeclarations(entries);
  program.annotations = entries.map((entry) => entry.annotation);
}

defineStage('annotations', parseAnnotations);

// OPA refuses a METADATA block as it parses the module, so that refusal comes before any error of an earlier stage.
// An earlier stage here may also raise what OPA's later stages raise (rule conflicts, undefined functions, safety,
// recursion, types, all after SetAnnotationSet): the annotation set's errors come before those.
const EARLIER = new Set(STAGES.slice(0, STAGES.indexOf('annotations')));
const LATER = new Set([CODES.type, CODES.unsafeVar, CODES.recursion]);

onStageError((name, error, program) => {
  if (!EARLIER.has(name)) return false;
  const entries = readModules(program);
  if (LATER.has(error?.code)) checkRedeclarations(entries);
  return false;
});
