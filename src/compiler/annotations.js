// L095-annotations: METADATA comment blocks: their YAML, scopes and placement, the annotation
// errors. Its row is in DESIGN.md "Leaves".
//
// OPA v1.23.0 reads annotations in its parser (ProcessAnnotation, as opa eval sets it), so a block's
// YAML, its field types, its scope's fit to the statement below it and an entrypoint's scope are
// rego_parse_errors, raised before any compile stage; the compiler's annotation set then refuses a
// package, document or subpackages annotation declared twice for one path, a rego_type_error naming
// where the first stands. This stage runs at the design's `annotations` point and, through a stage
// review, reports the parse errors ahead of an earlier stage's refusal, as OPA's order has them.
//
// A block is a comment at column 1 whose text, trimmed, starts with METADATA, and the column-1
// comments on the rows right below it; their text past the # (and one space) is the YAML. The block
// attaches to the first package, import or rule below its first row, however far below: an annotation
// inside a rule body attaches to the next rule, one after the last statement to nothing. Scope
// defaults to rule below a rule (document when entrypoint is true) and package below a package;
// below an import, or below nothing, no scope fits. Decoded annotations are kept on the program and
// each module (non-enumerably, so no later stage walks them) for L096-metadata to read.

import { onStageError } from '../core/compile.js';
import { CODES, compileErrors, regoError } from '../core/errors.js';
import { defineStage } from '../core/registry.js';
import { compareStrings } from '../core/value.js';
import { tokenize } from '../lexer/lexer.js';
import { decodeAnnotation } from './annotations/fields.js';
import { parseYAML, YamlError } from './annotations/yaml.js';

const SCOPES = ['rule', 'document', 'package', 'subpackages'];

// The METADATA blocks of a module's comments: [{line, endLine, yaml}], in source order.
function blocksOf(comments) {
  const blocks = [];
  for (let i = 0; i < comments.length;) {
    const first = comments[i];
    if (first.col !== 1 || !first.text.slice(1).trimStart().startsWith('METADATA')) {
      i += 1;
      continue;
    }
    let end = i + 1;
    while (end < comments.length && comments[end].col === 1 &&
      comments[end].line === comments[end - 1].line + 1 &&
      !comments[end].text.slice(1).trimStart().startsWith('METADATA')) end += 1;
    const yaml = comments.slice(i + 1, end)
      .map((comment) => comment.text.slice(1).replace(/^ /, ''))
      .join('\n');
    blocks.push({ line: first.line, endLine: comments[end - 1].line, yaml: yaml === '' ? '' : `${yaml}\n` });
    i = end;
  }
  return blocks;
}

// The statements of a module with their source lines: the package, the imports and the rules. The
// parser gives only rules a line; the module's text starts at its package, so tokenizing it gives
// every statement's line relative to the first rule's, which anchors the rest. A module with no
// rules has no anchor: its package and imports keep relative lines, and a block outside the text is
// placed by the heuristics in statementBelow.
function statementsOf(module) {
  const { tokens } = tokenize(module.text);
  const statements = [
    { kind: 'package', node: module.package, text: module.package.text },
    ...(module.imports ?? []).map((node) => ({ kind: 'import', node, text: node.text })),
    ...module.rules.map((node) => ({ kind: 'rule', node, text: node.text, line: node.line })),
  ];
  let from = 0;
  for (const stmt of statements) {
    const token = tokens.find((t) => t.start >= from && module.text.startsWith(stmt.text, t.start));
    stmt.relLine = token === undefined ? null : token.line;
    if (token !== undefined) from = token.start + stmt.text.length;
  }
  const anchor = statements.find((stmt) => stmt.kind === 'rule' && stmt.relLine !== null);
  let delta = anchor === undefined ? null : anchor.line - anchor.relLine;
  if (delta === null) {
    // No rule anchors the text, but a comment inside it does: the inside comments are a subsequence
    // of the module's, at one constant line offset.
    const inside = tokenize(module.text).comments;
    const all = module.comments ?? [];
    const byLine = new Map(all.map((comment) => [comment.line, comment]));
    const candidates = inside.length === 0 ? [] : all
      .filter((comment) => comment.text === inside[0].text && comment.col === inside[0].col)
      .map((comment) => comment.line - inside[0].line)
      .filter((d) => inside.every((comment) => {
        const match = byLine.get(comment.line + d);
        return match !== undefined && match.text === comment.text && match.col === comment.col;
      }));
    if (candidates.length === 1) delta = candidates[0];
  }
  for (const stmt of statements) {
    stmt.line = stmt.kind === 'rule' ? stmt.node.line
      : delta === null || stmt.relLine === null ? null : stmt.relLine + delta;
  }
  return { statements, delta, tokens };
}

// The statement a block at `line` attaches to: the first package, import or rule below it. With no
// rule to anchor lines, a block inside the module text (its comments tokenize there) sits below the
// package, so the next import or nothing; a block outside the text is before the package when it
// precedes every comment inside, and otherwise after the last statement.
function statementBelow(module, placed, line) {
  const { statements, delta } = placed;
  if (delta !== null) return statements.find((stmt) => stmt.line !== null && stmt.line > line) ?? null;
  const inside = tokenize(module.text).comments;
  const mine = (module.comments ?? []).filter((comment) => comment.line >= line);
  const inText = inside.some((comment) => comment.text.slice(1).trimStart().startsWith('METADATA') &&
    mine.some((c) => c.text === comment.text));
  if (!inText) {
    const firstInside = inside[0];
    const before = firstInside === undefined || line < (module.comments ?? [])
      .filter((comment) => comment.text === firstInside.text).at(-1)?.line;
    return before ? statements[0] : null;
  }
  const rel = inside.find((comment) => comment.text.slice(1).trimStart().startsWith('METADATA') &&
    mine.some((c) => c.text === comment.text));
  return statements.find((stmt) => stmt.kind !== 'package' && stmt.relLine !== null && stmt.relLine > rel.line) ?? null;
}

// The ground prefix of a rule's path under its package: the document an annotation targets.
function targetPath(module, stmt) {
  const pkg = module.package.path.map((seg) => seg.value);
  if (stmt === null || stmt.kind !== 'rule') return pkg;
  const path = [...pkg, stmt.node.ref.head.name];
  for (const seg of stmt.node.ref.path) {
    if (seg.kind !== 'Scalar') break;
    path.push(seg.value);
  }
  return path;
}

// One module's annotations and its parse errors, in OPA's order: every block's YAML first, then
// each annotation's scope and entrypoint fit.
function moduleAnnotations(module, index) {
  const placed = statementsOf(module);
  const annotations = [];
  const errors = [];
  for (const block of blocksOf(module.comments ?? [])) {
    let decoded;
    try {
      if (block.yaml.trim() === '') throw new YamlError('expected METADATA block, found whitespace');
      decoded = decodeAnnotation(parseYAML(block.yaml));
    } catch (err) {
      if (!(err instanceof YamlError)) throw err;
      errors.push({ code: CODES.parse, message: err.message });
      continue;
    }
    const stmt = statementBelow(module, placed, block.line);
    annotations.push({
      ...decoded, module: index, line: block.line, endLine: block.endLine,
      nodeKind: stmt?.kind ?? null, rule: stmt?.kind === 'rule' ? stmt.node : null,
      path: targetPath(module, stmt),
    });
  }
  if (errors.length > 0) return { annotations, errors };
  for (const annotation of annotations) {
    if (annotation.scope === '') {
      if (annotation.nodeKind === 'rule') annotation.scope = annotation.entrypoint ? 'document' : 'rule';
      else if (annotation.nodeKind === 'package') annotation.scope = 'package';
      else if (annotation.nodeKind === 'import') annotation.scope = 'import';
    }
    const scopeError = scopeFit(annotation);
    if (scopeError !== null) errors.push(scopeError);
    if (annotation.entrypoint && annotation.scope !== 'document' && annotation.scope !== 'package') {
      errors.push({
        code: CODES.parse,
        message: `annotation entrypoint applied to non-document or package scope '${annotation.scope}'`,
      });
    }
  }
  return { annotations, errors };
}

function scopeFit(annotation) {
  const { scope, nodeKind } = annotation;
  const have = nodeKind === null ? '' : ` (have ${nodeKind})`;
  if ((scope === 'rule' || scope === 'document') && nodeKind !== 'rule') {
    return { code: CODES.parse, message: `annotation scope '${scope}' must be applied to rule${have}` };
  }
  if ((scope === 'package' || scope === 'subpackages') && nodeKind !== 'package') {
    return { code: CODES.parse, message: `annotation scope '${scope}' must be applied to package${have}` };
  }
  if (!SCOPES.includes(scope)) {
    return {
      code: CODES.parse,
      message: `invalid annotation scope '${scope}'. Use one of 'rule', 'document', 'package', or 'subpackages'`,
    };
  }
  return null;
}

// The redeclared error of the annotation set: package scope once per package path, document and
// subpackages once per target path between them, modules in file-name order.
function redeclared(modules, perModule) {
  const ordered = modules.map((_, index) => index)
    .sort((a, b) => compareStrings(`module-${a}.rego`, `module-${b}.rego`));
  const seen = new Map();
  for (const index of ordered) {
    for (const annotation of perModule[index]) {
      if (annotation.scope === 'rule') continue;
      const key = `${annotation.scope === 'package' ? 'package' : 'path'}:${JSON.stringify(annotation.path)}`;
      const first = seen.get(key);
      if (first !== undefined) {
        return {
          code: CODES.type,
          message: `${annotation.scope} annotation redeclared: module-${first.module}.rego:${first.line}`,
        };
      }
      seen.set(key, annotation);
    }
  }
  return null;
}

/**
 * parseAnnotations(program): the `annotations` stage: each METADATA block read, checked and attached
 * to its rule, package or document, as program.annotations and each module's annotations.
 */
export function parseAnnotations(program) {
  const perModule = [];
  for (const [index, module] of program.modules.entries()) {
    const { annotations, errors } = moduleAnnotations(module, index);
    if (errors.length > 0) throw compileErrors(errors);
    perModule.push(annotations);
  }
  const again = redeclared(program.modules, perModule);
  if (again !== null) throw regoError(again.code, again.message);
  program.annotations = perModule.flat();
  program.modules.forEach((module, index) => {
    Object.defineProperty(module, 'annotations', {
      value: perModule[index], writable: true, configurable: true,
    });
  });
}

defineStage('annotations', parseAnnotations);

// OPA parses annotations before compiling, so their parse errors precede an earlier stage's
// refusal; the redeclared error keeps this stage's place.
onStageError((stage, error, program) => {
  if (stage === 'annotations') return false;
  for (const [index, module] of program.modules.entries()) {
    const { errors } = moduleAnnotations(module, index);
    if (errors.length > 0) throw compileErrors(errors);
  }
  return false;
});
