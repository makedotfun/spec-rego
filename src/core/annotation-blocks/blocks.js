// METADATA comment blocks, as OPA v1.23.0 reads them when it loads a module (ast/parser.go, ast/annotations.go).
//
// A block opens with a comment in column 1 whose text begins with METADATA and takes the comments on the rows
// right below it, each in column 1; another METADATA comment opens the next block. Its lines, less one leading
// space, are YAML (yaml.js) and are read into OPA's fields (yaml-values.js, fields.js). The block belongs to the
// first statement that starts below its first row, the package, an import or a rule, and takes its scope
// from it when it names none: `rule` (`document` with an entrypoint) or `package`. OPA refuses a block (a YamlFault
// here) that is empty, is no YAML, holds a field of the wrong kind or a value it does not take, names a scope that is
// none of rule, document, package and subpackages, stands above the wrong kind of statement (rule and document want a
// rule, package and subpackages the package; above an import or above nothing no scope fits), or is an entrypoint
// under another scope than document or package.
//
// The rows of the statements: the module's text begins at `package` and ends with its last token, so the rows of its
// imports and its first rule are counted inside the text and moved by the row of the package clause. That row is the
// one the compiler was told (core/compile.js, `row`), else what the first rule's own row says, else what the
// comments say: those inside the text stand in the module's list too, and where that leaves a choice (a module with
// no rule), it is the first gap between comments that has room for the text and an empty line below it, else the row
// after the last comment.
//
// The core knows no lexer and no parser: the leaf that reads blocks hands them over as `syntax`, {tokenize,
// parseQuery}. A module's blocks are read once, whichever leaf asks for them first, and kept with its node.
//
// The annotations of a program are gathered by what they speak of, as OPA v1.23.0's BuildAnnotationSet: modules by their
// file names, blocks in source order. A rule may have several rule-scoped annotations; a second package-scoped one
// for one package, a second document-scoped one for one rule path and a second subpackages-scoped one for one package
// path is `rego_type_error: <scope> annotation redeclared: module-<i>.rego:<row>`, the place being the first one's.

import { CODES, regoError } from '../errors.js';
import { YamlFault, trimSpace } from './characters.js';
import { annotationOf } from './fields.js';
import { rawOf } from './yaml-values.js';
import { readYaml } from './yaml.js';

// The rows, inside the module's text, of its imports and of its first rule (undefined with no rule).
function rowsInside(module, tokens) {
  let end = module.package.text.length;
  const next = () => tokens.find((token) => token.start >= end);
  const imports = module.imports.map((entry) => {
    const token = next();
    end = token.start + entry.text.length;
    return token.line;
  });
  return { imports, rule: module.rules.length > 0 ? next().line : undefined };
}

// Whether the text's comments `inside` are those of the module's list from the one at `front` on.
function standsAt(all, inside, front) {
  const shift = all[front].line - inside[0].line;
  return inside.every((comment, k) => {
    const same = all[front + k];
    return same.text === comment.text && same.line - comment.line === shift && (comment.line === 1 || same.col === comment.col);
  });
}

// The row the text begins on when `front` comments stand above it: undefined when they leave no room for it.
function rowAfter(module, inside, front, height) {
  const above = module.comments[front - 1]?.line ?? 0;
  const below = module.comments[front + inside.length];
  if (inside.length > 0 && !standsAt(module.comments, inside, front)) return undefined;
  const row = inside.length > 0 ? module.comments[front].line - inside[0].line + 1 : above + 1;
  const beside = below !== undefined && below.col > 1 ? 1 : 0;
  if (row <= above || (below !== undefined && row + height > below.line + beside)) return undefined;
  return row;
}

// The row by the comments alone: the first place with an empty line to spare, else the last place there is.
function byComments(module, inside) {
  const height = module.text.split(/\r\n|\r|\n/).length;
  const places = [];
  for (let front = 0; front + inside.length <= module.comments.length; front++) {
    const row = rowAfter(module, inside, front, height);
    if (row !== undefined) places.push({ row, below: module.comments[front + inside.length] });
  }
  const roomy = places.find(({ row, below }) => below === undefined || below.col > 1 || row + height < below.line);
  return (roomy ?? places.at(-1))?.row ?? 1;
}

// [{kind: 'package' | 'import' | 'rule', row, rule}] of a Module node, by row.
function statementsOf(module, tokenize) {
  const { tokens, comments } = tokenize(module.text);
  const inside = rowsInside(module, tokens);
  const first = module.row ?? (inside.rule === undefined ? byComments(module, comments) : module.rules[0].line - inside.rule + 1);
  const statements = [
    { kind: 'package', row: first },
    ...inside.imports.map((row) => ({ kind: 'import', row: row + first - 1 })),
    ...module.rules.map((rule) => ({ kind: 'rule', row: rule.line, rule })),
  ];
  return statements.sort((a, b) => a.row - b.row);
}

const opens = (comment) => comment.col === 1 && trimSpace(comment.text.slice(1)).startsWith('METADATA');

// The blocks of a module's comments: each the opening comment and the comments that go on with it.
function blocksOf(comments) {
  const blocks = [];
  comments.forEach((comment, k) => {
    const last = blocks[blocks.length - 1];
    const goesOn = last !== undefined && last.at === k - 1 && comment.col === 1 && comment.line === comments[k - 1].line + 1;
    if (opens(comment)) blocks.push({ at: k, comments: [comment] });
    else if (goesOn) [last.at] = [k, last.comments.push(comment)];
  });
  return blocks.map((block) => block.comments);
}

function read(block, syntax) {
  const text = block.slice(1).map((comment) => `${comment.text.slice(1).replace(/^ /, '')}\n`).join('');
  if (trimSpace(text) === '') throw new YamlFault('expected METADATA block, found whitespace');
  return { ...annotationOf(rawOf(readYaml(text)), syntax), row: block[0].line };
}

const WANTS = { rule: 'rule', document: 'rule', package: 'package', subpackages: 'package' };

// The annotation with its statement and the scope that gives it, as OPA's checkAnnotationScopes.
function placed(annotation, statement, module) {
  const kind = statement?.kind;
  const scope = annotation.scope || { rule: annotation.entrypoint ? 'document' : 'rule', package: 'package', import: 'import' }[kind] || '';
  if (WANTS[scope] === undefined) throw new YamlFault(`invalid annotation scope '${scope}'. Use one of 'rule', 'document', 'package', or 'subpackages'`);
  if (WANTS[scope] !== kind) throw new YamlFault(`annotation scope '${scope}' must be applied to ${WANTS[scope]}`);
  if (annotation.entrypoint && scope !== 'document' && scope !== 'package') throw new YamlFault(`annotation entrypoint applied to non-document or package scope '${scope}'`);
  return { ...annotation, scope, module, rule: statement.rule ?? null };
}

function readModule(module, index, syntax) {
  const blocks = blocksOf(module.comments ?? []);
  if (blocks.length === 0) return [];
  const annotations = blocks.map((block) => read(block, syntax));
  const statements = statementsOf(module, syntax.tokenize);
  return annotations.map((annotation) => placed(annotation, statements.find((statement) => statement.row > annotation.row), index));
}

const kept = new WeakMap();

/**
 * annotationsOf(module, index, syntax): the annotations of the Module node at `index`, in source order: each its
 * fields (fields.js annotationOf), its `row`, its `module` index and the `rule` node it stands above, or null above
 * the package. Throws a YamlFault for a module OPA refuses to load.
 */
export function annotationsOf(module, index, syntax) {
  if (!kept.has(module)) {
    try {
      kept.set(module, readModule(module, index, syntax));
    } catch (error) {
      if (!(error instanceof YamlFault)) throw error;
      kept.set(module, error);
    }
  }
  const found = kept.get(module);
  if (found instanceof YamlFault) throw found;
  return found;
}

/** The key of a path (an array of names) in the maps of a set. */
export const pathKey = (path) => JSON.stringify(path);

const packagePath = (module) => module.package.path.map((segment) => segment.value);

/** rulePath(rule, module): the path of a rule as far as it is fixed: its package, its name, the keys before the first variable. */
export function rulePath(rule, module) {
  const fixed = rule.ref.path.findIndex((segment) => segment.kind !== 'Scalar');
  const keys = (fixed < 0 ? rule.ref.path : rule.ref.path.slice(0, fixed)).map((segment) => segment.value);
  return [...packagePath(module), rule.ref.head.name, ...keys];
}

/** loadAnnotations(program, syntax): the annotations of each module; a block OPA refuses is its rego_parse_error. */
export function loadAnnotations(program, syntax) {
  try {
    return program.modules.map((module, index) => annotationsOf(module, index, syntax));
  } catch (error) {
    if (error instanceof YamlFault) throw regoError(CODES.parse, error.message);
    throw error;
  }
}

// The refusal of `annotation`, the second where `first` stands; it carries the annotation refused (`annotation`).
const redeclared = (annotation, first) => Object.assign(
  regoError(CODES.type, `${annotation.scope} annotation redeclared: module-${first.module}.rego:${first.row}`),
  { annotation },
);

// The annotation put under `path` of the tree `paths`, every path above it made a node of the tree too.
function put(paths, path, annotation) {
  path.forEach((_, k) => paths.set(pathKey(path.slice(0, k + 1)), paths.get(pathKey(path.slice(0, k + 1))) ?? null));
  paths.set(pathKey(path), annotation);
}

// One annotation into the set, as OPA's AnnotationSet.add.
function add(set, found, module) {
  const annotation = { ...found, path: found.rule === null ? packagePath(module) : rulePath(found.rule, module) };
  const key = pathKey(annotation.path);
  if (annotation.scope === 'rule') set.rules.set(annotation.rule, [...(set.rules.get(annotation.rule) ?? []), annotation]);
  else {
    const held = (annotation.scope === 'package' ? set.packages : set.paths).get(key);
    if (held) throw redeclared(annotation, held);
    if (annotation.scope === 'package') set.packages.set(key, annotation);
    else put(set.paths, annotation.path, annotation);
  }
  return annotation;
}

/**
 * gatherAnnotations(program, syntax): {modules: the annotations of each module, in source order; rules: a Map from a
 * rule node to its rule-scoped ones; packages: a Map from a package path's key to its package-scoped one; paths: a
 * Map from a path's key to the document- or subpackages-scoped one there, or null for a path above one}.
 */
export function gatherAnnotations(program, syntax) {
  const loaded = loadAnnotations(program, syntax);
  const set = { modules: loaded.map(() => []), rules: new Map(), packages: new Map(), paths: new Map() };
  const order = loaded.map((_, index) => index).sort((a, b) => (`module-${a}.rego` < `module-${b}.rego` ? -1 : 1));
  for (const index of order) set.modules[index] = loaded[index].map((annotation) => add(set, annotation, program.modules[index]));
  return set;
}
