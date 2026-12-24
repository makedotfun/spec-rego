// L095-annotations: the `annotations` stage (DESIGN.md "Compile stages"): each METADATA comment block's YAML
// (annotations/yaml.js) read into an annotation (annotations/fields.js) and attached to the statement below it --
// the package, an import, or a rule -- as OPA's parser does. A block is a comment at column 1 whose text, trimmed,
// begins with METADATA, and the comments at column 1 on the rows after it; the YAML is those comments' text with
// one leading space dropped. The scope defaults by the statement (rule, or document for an entrypoint; package;
// an import or nothing below is OPA's invalid-scope parse error), a scope that does not fit its statement and an
// entrypoint outside document/package scope are parse errors, and a package, document or subpackages annotation
// declared twice for one path is OPA's redeclared type error. The set is left on program.annotations for
// L096-metadata: every annotation, and the rule, package, document and subpackages ones by target path.

import { onStageError } from '../core/compile.js';
import { CODES, compileErrors, regoError } from '../core/errors.js';
import { defineStage } from '../core/registry.js';
import { keyOf } from '../core/value.js';
import { annotationOf } from './annotations/fields.js';
import { YamlError } from './annotations/scalar.js';
import { parseYaml } from './annotations/yaml.js';

const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const fileOrder = (modules) => modules.map((m, i) => i).sort((a, b) => byText(`module-${a}.rego`, `module-${b}.rego`));
const pathKey = (path) => path.map((seg) => keyOf(seg)).join('\u0000');

const isMetadata = (comment) => comment.col === 1 && comment.text.slice(1).trimStart().startsWith('METADATA');

// The METADATA blocks of a module's comments: each a list of comments, the METADATA one first.
function blocksOf(comments) {
  const blocks = [];
  for (let i = 0; i < comments.length; i += 1) {
    if (!isMetadata(comments[i])) continue;
    const block = [comments[i]];
    while (i + 1 < comments.length) {
      const next = comments[i + 1];
      if (next.col !== 1 || next.line - 1 !== block[block.length - 1].line || isMetadata(next)) break;
      block.push(next);
      i += 1;
    }
    blocks.push(block);
  }
  return blocks;
}

// The line each statement of `module` stands on. A rule carries its line; the package and imports do not, so
// theirs are read off module.text (the source from the package token on), anchored by the first rule's line, or
// by the comments the text holds when there is no rule.
function statementLines(module) {
  const lines = new Map();
  const text = module.text ?? '';
  const newlines = (index) => text.slice(0, index).match(/\n/g)?.length ?? 0;
  let base = null;
  let searchFrom = 0;
  for (const rule of module.rules) {
    const at = text.indexOf(rule.text, searchFrom);
    if (at === -1) break;
    if (base === null) base = rule.line - newlines(at);
    searchFrom = at + rule.text.length;
  }
  if (base === null) {
    base = 1;
    for (const comment of module.comments) {
      const at = text.indexOf(comment.text);
      if (at !== -1) { base = comment.line - newlines(at); break; }
    }
    // No comment stands in the text and no rule anchors it: comments from line 1 stand before the package.
    if (base === 1 && module.comments[0]?.line === 1) {
      base = module.comments[module.comments.length - 1].line + 1;
    }
  }
  lines.set(module.package, base);
  let from = 0;
  for (const imp of module.imports) {
    const at = text.indexOf(imp.text, from);
    lines.set(imp, at === -1 ? base : base + newlines(at));
    if (at !== -1) from = at + imp.text.length;
  }
  for (const rule of module.rules) lines.set(rule, rule.line);
  return lines;
}

const packagePath = (module) => module.package.path.map((seg) => seg.value);

// A rule's document path: its package, its name, and the ground segments of its head ref.
function rulePath(module, rule) {
  const path = [...packagePath(module), rule.ref.head.name];
  for (const seg of rule.ref.path) {
    if (seg.kind !== 'Scalar') break;
    path.push(seg.value);
  }
  return path;
}

// The statements of a module in source order, each {kind, node, line, path}.
function statementsOf(module) {
  const lines = statementLines(module);
  const statements = [{ kind: 'package', node: module.package, line: lines.get(module.package), path: packagePath(module) }];
  for (const imp of module.imports) statements.push({ kind: 'import', node: imp, line: lines.get(imp), path: null });
  for (const rule of module.rules) statements.push({ kind: 'rule', node: rule, line: rule.line, path: rulePath(module, rule) });
  return statements.sort((a, b) => a.line - b.line);
}

// One block read into an annotation attached to the statement below it.
function readBlock(block, statements, moduleIndex) {
  const yaml = block.slice(1).map((c) => c.text.slice(1).replace(/^ /, '')).join('\n');
  if (yaml.trim() === '') throw new YamlError('expected METADATA block, found whitespace');
  const annotation = annotationOf(parseYaml(yaml));
  annotation.module = moduleIndex;
  annotation.line = block[0].line;
  const below = statements.find((s) => s.line > block[0].line) ?? null;
  annotation.node = below?.node ?? null;
  annotation.path = below?.path ?? null;
  if (annotation.scope === '') {
    if (below?.kind === 'rule') annotation.scope = annotation.entrypoint ? 'document' : 'rule';
    else if (below?.kind === 'package') annotation.scope = 'package';
    else if (below?.kind === 'import') annotation.scope = 'import';
  }
  return { annotation, below };
}

function scopeError(annotation, below) {
  const want = { rule: 'rule', document: 'rule', package: 'package', subpackages: 'package' }[annotation.scope];
  if (want === undefined) {
    return `invalid annotation scope '${annotation.scope}'. Use one of 'rule', 'document', 'package', or 'subpackages'`;
  }
  if (below?.kind !== want) return `annotation scope '${annotation.scope}' must be applied to ${want} (have ${below?.kind ?? ''})`;
  if (annotation.entrypoint && annotation.scope !== 'document' && annotation.scope !== 'package') {
    return `annotation entrypoint applied to non-document or package scope '${annotation.scope}'`;
  }
  return null;
}

// Every module's annotations and parse errors, in file-name order.
function collect(program) {
  const annotations = [];
  const errors = [];
  for (const index of fileOrder(program.modules)) {
    const module = program.modules[index];
    const statements = statementsOf(module);
    for (const block of blocksOf(module.comments)) {
      try {
        const { annotation, below } = readBlock(block, statements, index);
        const problem = scopeError(annotation, below);
        if (problem !== null) errors.push(problem);
        else annotations.push(annotation);
      } catch (err) {
        if (!(err instanceof YamlError)) throw err;
        errors.push(err.message);
      }
    }
  }
  return { annotations, errors };
}

// The annotation set of `annotations`, with OPA's redeclared errors: one package annotation per package path,
// one document or subpackages annotation per target path.
function buildSet(annotations) {
  const set = { all: annotations, byRule: new Map(), package: new Map(), document: new Map(), subpackages: new Map() };
  const errors = [];
  const claim = (table, annotation) => {
    const key = pathKey(annotation.path);
    const existing = table.get(key);
    if (existing !== undefined) {
      errors.push({
        code: CODES.type,
        message: `${annotation.scope} annotation redeclared: module-${existing.module}.rego:${existing.line}`,
      });
    } else table.set(key, annotation);
  };
  for (const annotation of annotations) {
    if (annotation.scope === 'rule') {
      const list = set.byRule.get(annotation.node) ?? [];
      list.push(annotation);
      set.byRule.set(annotation.node, list);
    } else claim(set[annotation.scope], annotation);
  }
  return { set, errors };
}

/** parseAnnotations(program): the `annotations` stage; attaches program.annotations (the header). */
export function parseAnnotations(program) {
  const { annotations, errors } = collect(program);
  if (errors.length > 0) throw compileErrors(errors.map((message) => ({ code: CODES.parse, message })));
  const { set, errors: redeclared } = buildSet(annotations);
  if (redeclared.length > 0) throw compileErrors(redeclared);
  program.annotations = set;
}

defineStage('annotations', parseAnnotations);

// OPA reads the blocks as it parses, before any compile stage: a parse error of a block stands over an earlier
// stage's refusal.
onStageError((stage, error, program) => {
  if (stage === 'annotations') return false;
  const { errors } = collect(program);
  if (errors.length > 0) throw regoError(CODES.parse, errors[0]);
  return false;
});
