// L095-annotations: METADATA comment blocks (DESIGN.md "Leaves"). A block starts at a column-1 comment whose text
// begins METADATA and runs over the column-1 comments on the lines right after it; their text, past the '#' and one
// space, is YAML (annotations/yaml.js), checked and normalized by annotations/validate.js. Each block attaches to
// the package or rule it precedes, its scope defaulting to that statement's, and the records land on
// program.annotations, module.annotations and the rule they annotate, for L096-metadata to read. OPA parses
// annotations with the module, so a bad block is a rego_parse_error ahead of any earlier stage's refusal: the review
// below re-asks that question when an earlier stage fails. Schema annotations are judged after every stage, where
// OPA's type checker would meet them (annotations/schemas.js).

import { afterStages, onStageError } from '../core/compile.js';
import { CODES, compileErrors } from '../core/errors.js';
import { defineStage } from '../core/registry.js';
import { checkSchemas } from './annotations/schemas.js';
import { annotationOf } from './annotations/validate.js';
import { YamlError, parseYaml } from './annotations/yaml.js';

const SCOPES = new Set(['rule', 'document', 'package', 'subpackages']);

// The METADATA blocks of a module's comments: {start, end, yaml} with 1-based lines.
function blocksOf(module) {
  const blocks = [];
  const comments = module.comments ?? [];
  for (let i = 0; i < comments.length; i++) {
    const first = comments[i];
    if (!isMetadata(first)) continue;
    const lines = [];
    let end = first.line;
    while (i + 1 < comments.length) {
      const next = comments[i + 1];
      if (next.col !== 1 || next.line !== end + 1 || isMetadata(next)) break;
      i++;
      end = next.line;
      lines.push(yamlLine(next));
    }
    blocks.push({ start: first.line, end, yaml: lines.join('\n') });
  }
  return blocks;
}

const isMetadata = (comment) => comment.col === 1 && comment.text.slice(1).trimStart().startsWith('METADATA');

const yamlLine = (comment) => {
  const text = comment.text.slice(1);
  return text.startsWith(' ') ? text.slice(1) : text;
};

const packagePath = (module) => module.package.path.map((seg) => seg.value);

// A rule's document path: its package, its head name, and the scalar segments after it.
function rulePath(module, rule) {
  const path = [...packagePath(module), rule.ref.head.name];
  for (const seg of rule.ref.path) {
    if (seg.kind !== 'Scalar') break;
    path.push(seg.value?.text === undefined ? seg.value : seg.value.text);
  }
  return path;
}

// The line the package statement stands on, reckoned from the first rule's line and where its text sits in the
// module's; null when the module has no rule to reckon from.
function packageLine(module) {
  for (const rule of module.rules) {
    const at = module.text.indexOf(rule.text);
    if (at >= 0) return rule.line - module.text.slice(0, at).split('\n').length + 1;
  }
  return null;
}

// Whether a block stands before the package statement. With no rule to reckon the package line from, a block whose
// YAML is inside the module text (which starts at the package statement) stands after it.
function beforePackage(module, block, pkgLine) {
  if (pkgLine !== null) return block.end < pkgLine;
  const firstYaml = block.yaml.split('\n')[0]?.trim();
  return firstYaml === undefined || firstYaml === '' || !module.text.includes(firstYaml);
}

const parseError = (message) => ({ code: CODES.parse, message });

// Every annotation record of the program, with the errors OPA would report, in source order. Records are stored on
// the program, their modules and their rules as a side effect, once.
function collect(program) {
  if (program.annotations !== undefined) return program.annotationErrors;
  const records = [];
  const errors = [];
  program.modules.forEach((module, moduleIndex) => {
    module.annotations = [];
    const pkgLine = packageLine(module);
    for (const block of blocksOf(module)) {
      const record = recordOf(module, moduleIndex, block, pkgLine, errors);
      if (record !== null) {
        records.push(record);
        module.annotations.push(record);
        if (record.rule !== null) (module.rules[record.rule].annotations ??= []).push(record);
      }
    }
  });
  duplicates(records, errors);
  program.annotations = records;
  program.annotationErrors = errors;
  return errors;
}

function recordOf(module, moduleIndex, block, pkgLine, errors) {
  let annotation;
  try {
    annotation = annotationOf(parseYaml(block.yaml));
  } catch (err) {
    if (!(err instanceof YamlError)) throw err;
    errors.push(parseError(err.message));
    return null;
  }
  const nextIndex = module.rules.findIndex((rule) => rule.line > block.end);
  const nextRule = nextIndex < 0 ? null : module.rules[nextIndex];
  let scope = annotation.scope;
  if (scope === '') scope = beforePackage(module, block, pkgLine) ? 'package' : nextRule !== null ? 'rule' : '';
  if (!SCOPES.has(scope)) {
    errors.push(parseError(`invalid annotation scope '${scope}'`));
    return null;
  }
  if (annotation.entrypoint && scope !== 'rule' && scope !== 'package') {
    errors.push(parseError(`annotation entrypoint applied to non-rule or package scope '${scope}'`));
    return null;
  }
  if (scope === 'package' || scope === 'subpackages') {
    return { ...annotation, scope, path: packagePath(module), module: moduleIndex, rule: null, line: block.start };
  }
  if (nextRule === null) {
    errors.push(parseError(`invalid annotation scope '${scope}'`));
    return null;
  }
  return { ...annotation, scope, path: rulePath(module, nextRule), module: moduleIndex, rule: nextIndex, line: block.start };
}

// Document and subpackages annotations apply across files, so each path may carry only one of each.
function duplicates(records, errors) {
  const seen = new Set();
  for (const record of records) {
    if (record.scope !== 'document' && record.scope !== 'subpackages') continue;
    const key = `${record.scope}:${JSON.stringify(record.path)}`;
    if (seen.has(key)) {
      errors.push({ code: CODES.compile, message: `duplicate ${record.scope} annotation for path data.${record.path.join('.')}` });
    }
    seen.add(key);
  }
}

/** The `annotations` stage: every METADATA block parsed, checked and attached, or OPA's errors thrown. */
export function parseAnnotations(program) {
  const errors = collect(program);
  if (errors.length > 0) throw compileErrors(errors);
}

defineStage('annotations', parseAnnotations);

// OPA meets a bad METADATA block while parsing, before any compile stage: when an earlier stage refuses, a parse
// error from a block is the refusal OPA reports.
onStageError((stage, _error, program) => {
  if (stage === 'annotations') return false;
  const errors = collect(program).filter((e) => e.code === CODES.parse);
  if (errors.length > 0) throw compileErrors(errors);
  return false;
});

afterStages((program) => {
  collect(program);
  checkSchemas(program);
});
