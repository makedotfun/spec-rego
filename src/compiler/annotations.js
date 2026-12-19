// L095-annotations: METADATA comment blocks: their YAML, scopes and placement, the annotation errors (DESIGN.md
// "Compile stages": the `annotations` stage). Each module's blocks are read (annotations/blocks.js) and attached to
// the statement below them, as OPA's parser does with ProcessAnnotation on: the first package, import or rule whose
// row is past the block's; a block's scope defaults by that statement (rule, or document for an entrypoint; package;
// "import", which is no scope, so it is refused as OPA refuses it). Faulty blocks and misplaced scopes are OPA's
// parse errors; the annotation set is then built over the modules in file-name order, and a second package,
// document or subpackages annotation of one path is OPA's type error "<scope> annotation redeclared: <location>".
// The set is left in `program.annotations` for the builtins of L096-metadata.

import { CODES, compileErrors } from '../core/errors.js';
import { defineStage } from '../core/registry.js';
import { compareStrings } from '../core/value.js';
import { tokenize } from '../lexer/lexer.js';
import { parseModule } from '../parser/parser.js';
import { metadataBlocks, parseMetadataBlock } from './annotations/blocks.js';
import { writtenKey } from './modules.js';

const fileOf = (index) => `module-${index}.rego`;
const pathKey = (path) => path.map(writtenKey).join('/');

/** The package path of `mod` (without `data`): the segment values. */
export const packagePath = (mod) => mod.package.path.map((s) => s.value);

/** The ground prefix of a rule's head: its name and the scalar segments before the first non-scalar one. */
export function groundPrefix(ref) {
  const out = [ref.head.name];
  for (const seg of ref.path) {
    if (seg.kind !== 'Scalar') break;
    out.push(seg.value);
  }
  return out;
}

/** The path of `rule` (Rule.Ref().GroundPrefix() without `data`): its package path and its head's ground prefix. */
export const rulePath = (program, rule) => [...packagePath(program.modules[rule.module]), ...groundPrefix(rule.ref)];

// The source row of the module's first token, found from the module's text (which starts at that token) and the
// rows the parser kept: a rule's row, or the rows of the comments inside the text, or, with neither, the row past
// the last comment (every comment then sits above the package).
function firstRow(mod, textComments) {
  if (mod.rules.length > 0) {
    const again = parseModule(mod.text, mod.rules[0].module);
    return mod.rules[0].line - again.rules[0].line + 1;
  }
  const all = mod.comments;
  for (let k = 0; textComments.length > 0 && k + textComments.length <= all.length; k++) {
    const delta = all[k].line - textComments[0].line;
    if (textComments.every((c, j) => all[k + j].text === c.text && all[k + j].line - c.line === delta)) return delta + 1;
  }
  return all.reduce((max, c) => Math.max(max, c.line), 0) + 1;
}

// The module's statements with their rows: {kind: 'package' | 'import' | 'rule', node, row}, by row.
function statements(mod) {
  const { tokens, comments } = tokenize(mod.text);
  const delta = firstRow(mod, comments) - 1;
  const importRows = tokens
    .filter((t, i) => t.type === 'keyword' && t.value === 'import' && (i === 0 || tokens[i - 1].value !== '.'))
    .map((t) => t.line + delta);
  const out = [{ kind: 'package', node: mod.package, row: 1 + delta }];
  mod.imports.forEach((imp, i) => out.push({ kind: 'import', node: imp, row: importRows[i] ?? 1 + delta }));
  for (const rule of mod.rules) out.push({ kind: 'rule', node: rule, row: rule.line });
  return out.sort((a, b) => a.row - b.row);
}

// Each annotation attached to the first statement below its block (attachAnnotationsNodes).
function attach(mod, annotations) {
  const stmts = statements(mod);
  for (const a of annotations) a.node = stmts.find((s) => s.row > a.line) ?? null;
}

function scopeAttachmentError(a) {
  const have = a.node === null ? '' : ` (have ${a.node.kind})`;
  switch (a.scope) {
    case 'rule':
    case 'document':
      return a.node?.kind === 'rule' ? null : `annotation scope '${a.scope}' must be applied to rule${have}`;
    case 'package':
    case 'subpackages':
      return a.node?.kind === 'package' ? null : `annotation scope '${a.scope}' must be applied to package${have}`;
    default:
      return `invalid annotation scope '${a.scope}'. Use one of 'rule', 'document', 'package', or 'subpackages'`;
  }
}

// checkAnnotationScopes: the default scopes, then each annotation's scope checked against its statement.
function scopeErrors(annotations) {
  const errors = [];
  for (const a of annotations) {
    if (a.scope === '' && a.node !== null) {
      if (a.node.kind === 'rule') a.scope = a.entrypoint ? 'document' : 'rule';
      else a.scope = a.node.kind;
    }
    const misplaced = scopeAttachmentError(a);
    if (misplaced !== null) errors.push(misplaced);
    if (a.entrypoint && a.scope !== 'document' && a.scope !== 'package') {
      errors.push(`annotation entrypoint applied to non-document or package scope '${a.scope}'`);
    }
  }
  return errors;
}

// The annotations of one module, or its parse errors: a faulty block's message, else the scope errors.
function moduleAnnotations(mod, index) {
  const blocks = metadataBlocks(mod.comments ?? []);
  const annotations = [];
  const errors = [];
  for (const block of blocks) {
    try {
      annotations.push({ ...parseMetadataBlock(block), module: index });
    } catch (e) {
      if (e.name !== 'AnnotationError') throw e;
      errors.push(e.message);
    }
  }
  if (errors.length === 0 && annotations.length > 0) {
    attach(mod, annotations);
    errors.push(...scopeErrors(annotations));
  }
  return { annotations, errors };
}

const location = (a) => `${fileOf(a.module)}:${a.line}`;

// AnnotationSet.add: the annotation in the set, or the redeclaration error.
function addToSet(set, program, a) {
  const kind = a.node?.kind;
  if (a.scope === 'rule' && kind === 'rule') {
    const list = set.byRule.get(a.node.node) ?? [];
    set.byRule.set(a.node.node, [...list, a]);
  } else if (a.scope === 'package' && kind === 'package') {
    const key = pathKey(packagePath(program.modules[a.module]));
    const exist = set.byPackage.get(key);
    if (exist !== undefined) return `package annotation redeclared: ${location(exist)}`;
    set.byPackage.set(key, a);
  } else if ((a.scope === 'document' && kind === 'rule') || (a.scope === 'subpackages' && kind === 'package')) {
    const path = kind === 'rule' ? rulePath(program, a.node.node) : packagePath(program.modules[a.module]);
    const exist = set.byPath.get(pathKey(path));
    if (exist !== undefined) return `${a.scope} annotation redeclared: ${location(exist)}`;
    set.byPath.set(pathKey(path), a);
  }
  return null;
}

/** The `annotations` stage: each METADATA block read and attached to its rule, package or document. */
export function parseAnnotations(program) {
  const perModule = program.modules.map(moduleAnnotations);
  const parseErrors = perModule.flatMap(({ errors }) => errors);
  if (parseErrors.length > 0) throw compileErrors(parseErrors.map((message) => ({ code: CODES.parse, message })));
  const set = { byRule: new Map(), byPackage: new Map(), byPath: new Map() };
  const order = program.modules.map((_, i) => i).sort((a, b) => compareStrings(fileOf(a), fileOf(b)));
  const errors = [];
  for (const i of order) {
    for (const a of perModule[i].annotations) {
      const redeclared = addToSet(set, program, a);
      if (redeclared !== null) errors.push({ code: CODES.type, message: redeclared });
    }
  }
  if (errors.length > 0) throw compileErrors(errors);
  program.annotations = set;
}

const setOf = (program) => program.annotations ?? { byRule: new Map(), byPackage: new Map(), byPath: new Map() };

/** The rule-scope annotations attached to `rule` itself, in source order. */
export const ruleScope = (program, rule) => setOf(program).byRule.get(rule) ?? [];

/** The document-scope annotation of the rule path `path` (without `data`), or null. */
export const documentScope = (program, path) => setOf(program).byPath.get(pathKey(path)) ?? null;

/** The package-scope annotation of the package path `path`, or null. */
export const packageScope = (program, path) => setOf(program).byPackage.get(pathKey(path)) ?? null;

/** The subpackages-scope annotations on the package path `path` and the packages above it, root first. */
export function subpackagesScope(program, path) {
  const out = [];
  for (let n = 1; n <= path.length; n++) {
    const a = setOf(program).byPath.get(pathKey(path.slice(0, n)));
    if (a !== undefined) out.push(a);
  }
  return out;
}

defineStage('annotations', parseAnnotations);
