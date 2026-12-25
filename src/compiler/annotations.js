// L095-annotations: METADATA comment blocks: their YAML, scopes and placement, the annotation errors. Its
// row is in DESIGN.md "Leaves".
//
// The `annotations` stage, as OPA v1.23.0 reads a module (its parser with ProcessAnnotation, then the
// compiler's annotation set):
// - a block is a `# METADATA` comment at column 1 and the column-1 comments on the lines below it; their
//   text after `#` and one space is a YAML document (annotations/yaml.js) decoded into the annotation
//   fields (annotations/decode.js, annotations/fields.js). An empty block, bad YAML, a field of the wrong
//   shape, a bad author, related resource, schema or compile entry are rego_parse_error, as OPA's parser
//   reports them; only the code of a parse error is compared (DESIGN.md "What a case compares").
// - a block attaches to the first statement below it (package, import or rule). Its scope defaults by that
//   statement: package, rule (document when entrypoint is set), or the invalid 'import' and '' of an import
//   and of no statement at all. A rule/document scope must attach to a rule and a package/subpackages scope
//   to a package; entrypoint stands only at document or package scope. Those refusals are rego_parse_error
//   in OPA's words.
// - a package, document or subpackages annotation may be declared once per path, across modules taken in
//   file-name order; a second is rego_type_error `<scope> annotation redeclared: module-<i>.rego:<line>`,
//   naming the first. Rule-scope annotations are unlimited.
// - what it attaches: module.annotations, every block of the module in source order, and rule.annotations,
//   the document-scope annotations of the rule's path and the rule-scope ones above it that no earlier rule
//   of the path has claimed (OPA's attachRuleAnnotations), and program.annotations, all of them in
//   file-name order. An annotation is {scope, title, description, entrypoint, organizations, authors,
//   relatedResources, schemas, compile, custom, labels, line, module, target}, target {kind, path,
//   ruleIndex}: kind 'package', 'import', 'rule' or null, path the package path or the rule's
//   ground-prefix path (without the data root), ruleIndex the rule's index in its module or null. No
//   reference back to a rule node: the program is deep-copied by other leaves' checks (core/respell.js).
//   custom and labels are Rego objects or null.

import { CODES, compileErrors } from '../core/errors.js';
import { defineStage } from '../core/registry.js';
import { compareStrings, keyOf } from '../core/value.js';
import { decodeAnnotation } from './annotations/decode.js';
import { annotationFields } from './annotations/fields.js';
import { metadataBlocks, statementRows } from './annotations/statements.js';
import { parseYaml } from './annotations/yaml.js';
import { YamlError } from './annotations/yaml-util.js';

const packagePath = (module) => module.package.path.map((seg) => seg.value);

function rulePath(module, rule) {
  const path = [...packagePath(module), rule.ref.head.name];
  for (const seg of rule.ref.path) {
    if (seg.kind !== 'Scalar') break;
    path.push(seg.value);
  }
  return path;
}

const pathId = (path) => path.map((seg) => keyOf(seg)).join('\n');

// The statements of a module with their rows, package first, then imports, then rules, each kind in source
// order: the order OPA's statementBelow breaks a shared row by.
function statementsOf(module) {
  const rows = statementRows(module);
  return [
    { kind: 'package', row: rows.packageRow, path: packagePath(module), ruleIndex: null },
    ...(module.imports ?? []).map((imp, i) => ({ kind: 'import', row: rows.importRows[i], path: null, ruleIndex: null })),
    ...(module.rules ?? []).map((rule, i) => ({
      kind: 'rule', row: rows.ruleRows[i], path: rulePath(module, rule), ruleIndex: i,
    })),
  ];
}

const statementBelow = (statements, line) => statements
  .filter((stmt) => stmt.row > line)
  .sort((a, b) => a.row - b.row)[0] ?? null;

// One block read into an annotation, its target not yet chosen; throws YamlError as OPA's parser refuses it.
function readBlock(block, moduleIndex) {
  if (block.lines.join('\n').trim() === '') {
    throw new YamlError('expected METADATA block, found whitespace');
  }
  const raw = decodeAnnotation(parseYaml(block.lines));
  return {
    scope: raw.scope,
    title: raw.title,
    description: raw.description,
    entrypoint: raw.entrypoint,
    organizations: raw.organizations ?? [],
    ...annotationFields(raw),
    line: block.line,
    module: moduleIndex,
    target: { kind: null, path: null, ruleIndex: null },
  };
}

function scopeErrors(annotation) {
  const errors = [];
  const { scope, target } = annotation;
  const have = target.kind === null ? '' : ` (have ${target.kind})`;
  if (scope === 'rule' || scope === 'document') {
    if (target.kind !== 'rule') {
      errors.push(`annotation scope '${scope}' must be applied to rule${have}`);
    }
  } else if (scope === 'package' || scope === 'subpackages') {
    if (target.kind !== 'package') {
      errors.push(`annotation scope '${scope}' must be applied to package${have}`);
    }
  } else {
    errors.push(`invalid annotation scope '${scope}'. Use one of 'rule', 'document', 'package', or 'subpackages'`);
  }
  if (annotation.entrypoint && scope !== 'document' && scope !== 'package') {
    errors.push(`annotation entrypoint applied to non-document or package scope '${scope}'`);
  }
  return errors.map((message) => ({ code: CODES.parse, message }));
}

function defaultScope(annotation) {
  if (annotation.scope !== '') return;
  const { kind } = annotation.target;
  if (kind === 'rule') annotation.scope = annotation.entrypoint ? 'document' : 'rule';
  else if (kind === 'package') annotation.scope = 'package';
  else if (kind === 'import') annotation.scope = 'import';
}

// OPA's attachRuleAnnotations: each rule of a module gets the document-scope annotations of its path and
// the rule-scope ones above it, in module order; the last of those standing above a rule is claimed by it
// and does not reach the next rule of the path.
function attachToRules(module, annotations) {
  const groups = new Map();
  annotations.forEach((annotation, index) => {
    if (annotation.scope !== 'document' && annotation.scope !== 'rule') return;
    if (annotation.target.path === null) return;
    const id = pathId(annotation.target.path);
    if (!groups.has(id)) groups.set(id, { document: [], byLine: [], pending: [] });
    const group = groups.get(id);
    if (annotation.scope === 'document') group.document.push(index);
    else group.byLine.push({ index, line: annotation.line });
  });
  for (const rule of module.rules ?? []) {
    rule.annotations = [];
    const group = groups.get(pathId(rulePath(module, rule)));
    if (group === undefined) continue;
    while (group.byLine.length > 0 && group.byLine[0].line < rule.line) {
      const { index } = group.byLine.shift();
      const at = group.pending.findIndex((each) => each > index);
      group.pending.splice(at === -1 ? group.pending.length : at, 0, index);
    }
    const mine = [...group.document, ...group.pending].sort((a, b) => a - b);
    rule.annotations = mine.map((index) => annotations[index]);
    group.pending.pop();
  }
}

/** parseAnnotations(program): the `annotations` stage: each METADATA block read and attached to its rule, package or document. */
export function parseAnnotations(program) {
  const ordered = program.modules
    .map((module, index) => ({ module, index, file: `module-${index}.rego` }))
    .sort((a, b) => compareStrings(a.file, b.file));

  const parsed = [];
  const parseErrors = [];
  for (const { module, index } of ordered) {
    const annotations = [];
    for (const block of metadataBlocks(module.comments ?? [])) {
      try {
        annotations.push(readBlock(block, index));
      } catch (error) {
        if (!(error instanceof YamlError)) throw error;
        parseErrors.push({ code: CODES.parse, message: error.message });
      }
    }
    parsed.push({ module, index, annotations });
  }
  if (parseErrors.length > 0) throw compileErrors(parseErrors);

  const placementErrors = [];
  for (const { module, annotations } of parsed) {
    if (annotations.length === 0) continue;
    const statements = statementsOf(module);
    for (const annotation of annotations) {
      const stmt = statementBelow(statements, annotation.line);
      if (stmt !== null) annotation.target = { kind: stmt.kind, path: stmt.path, ruleIndex: stmt.ruleIndex };
      defaultScope(annotation);
      placementErrors.push(...scopeErrors(annotation));
    }
  }
  if (placementErrors.length > 0) throw compileErrors(placementErrors);

  const declared = new Map();
  const redeclared = [];
  for (const { annotations } of parsed) {
    for (const annotation of annotations) {
      if (annotation.scope === 'rule') continue;
      const id = `${annotation.scope === 'package' ? 'package' : 'path'}:${pathId(annotation.target.path)}`;
      const first = declared.get(id);
      if (first === undefined) declared.set(id, annotation);
      else {
        redeclared.push({
          code: CODES.type,
          message: `${annotation.scope} annotation redeclared: module-${first.module}.rego:${first.line}`,
        });
      }
    }
  }
  if (redeclared.length > 0) throw compileErrors(redeclared);

  program.annotations = [];
  for (const { module, annotations } of parsed) {
    module.annotations = annotations;
    attachToRules(module, annotations);
    program.annotations.push(...annotations);
  }
  return program.annotations;
}

defineStage('annotations', parseAnnotations);
