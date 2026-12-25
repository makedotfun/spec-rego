// L095-annotations: METADATA comment blocks: their YAML, scopes and placement, the annotation errors. Its row is in
// DESIGN.md "Leaves". The source form is OPA v1.23.0's: a comment line `# METADATA` starts a block, the comment
// lines directly below it are its YAML body, and the declaration on the next line (the package or a rule) is what
// the annotation attaches to. The `scope` key (default: `package` for a block before the package, else `rule`)
// decides where the annotation lives. The parsed annotations are kept on `program.annotations`:
//   {packages: Map<pathKey, annotation>, documents: Map<pathKey, annotation>, rules: WeakMap<rule, annotation>}
// and the `annotations` stage is registered here, by this leaf.

import { CODES, compileErrors } from '../core/errors.js';
import { defineStage } from '../core/registry.js';
import { parseAnnotationYaml } from './annotations/yaml.js';

const LEAF = 'L095-annotations';
const SCOPES = new Set(['rule', 'package', 'document', 'subpackages']);
export const pathKey = (path) => JSON.stringify(path);

function packagePathOf(module) {
  return (module.package?.path ?? []).map((seg) => seg.value);
}

function groundSegments(rule) {
  const out = [];
  for (const seg of rule.ref?.path ?? []) {
    if (seg.kind !== 'Scalar') break;
    out.push(seg.value);
  }
  return out;
}

/** The data path of the document a rule defines: its package, the rule's name, and its ground segments. */
export function rulePathOf(pkgPath, rule) {
  return [...pkgPath, rule.ref.head.name, ...groundSegments(rule)];
}

function normalizeAuthors(value) {
  if (!Array.isArray(value.authors)) return value;
  return {
    ...value,
    authors: value.authors.map((author) => (typeof author === 'string' ? { name: author } : author)),
  };
}

function metadataBlocks(comments) {
  const blocks = [];
  let i = 0;
  while (i < comments.length) {
    const comment = comments[i];
    if (!/^#\s*METADATA\s*$/.test(comment.text)) {
      i += 1;
      continue;
    }
    const startLine = comment.line;
    let endLine = comment.line;
    const contents = [];
    i += 1;
    while (i < comments.length && comments[i].line === endLine + 1 && comments[i].text.startsWith('#')) {
      contents.push(comments[i].text.slice(1).replace(/^ /, ''));
      endLine = comments[i].line;
      i += 1;
    }
    if (contents.some((line) => line.trim() !== '')) blocks.push({ startLine, endLine, contents });
  }
  return blocks;
}

function scopeError(scope) {
  return compileErrors([{
    code: CODES.compile,
    message: `${LEAF}: invalid annotation scope ${JSON.stringify(scope)}: must be rule, package, document or subpackages`,
  }]);
}

function parseAnnotationsImpl(program) {
  const annotations = {
    packages: new Map(),
    documents: new Map(),
    rules: new WeakMap(),
  };
  program.annotations = annotations;

  for (const module of program.modules ?? []) {
    const pkgPath = packagePathOf(module);
    const rules = module.rules ?? [];
    for (const block of metadataBlocks(module.comments ?? [])) {
      const rule = rules.find((r) => r.line === block.endLine + 1) ?? null;
      const parsed = parseAnnotationYaml(block.contents);
      const yaml = parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
      const scope = yaml.scope === undefined ? (rule === null ? 'package' : 'rule') : yaml.scope;
      if (typeof scope !== 'string' || !SCOPES.has(scope)) throw scopeError(scope);
      const annotation = normalizeAuthors({ ...yaml, scope });
      if (scope === 'rule' && rule !== null) {
        annotations.rules.set(rule, annotation);
      } else if (scope === 'document') {
        const path = rule === null ? pkgPath : rulePathOf(pkgPath, rule);
        annotations.documents.set(pathKey(path), annotation);
      } else if (scope === 'package' || scope === 'subpackages') {
        annotations.packages.set(pathKey(pkgPath), annotation);
      } else {
        // A rule-scoped annotation not attached to a rule is attached to the package path instead.
        annotations.packages.set(pathKey(pkgPath), annotation);
      }
    }
  }
}

// parseAnnotations(program): the `annotations` stage: each METADATA block read and attached to its rule, package or
// document.
export function parseAnnotations(program) {
  parseAnnotationsImpl(program);
}

defineStage('annotations', parseAnnotations);
