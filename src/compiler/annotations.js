// L095-annotations: METADATA comment blocks: their YAML, scopes and placement, the annotation errors. Its row is
// in DESIGN.md "Leaves".
//
// The `annotations` stage, as OPA v1.23.0 reads them (v1/ast/parser.go, v1/ast/annotations.go): a block starts at a
// column-1 comment whose text begins METADATA and runs over the column-1 comments on the rows below it; the rest
// is YAML (annotations/yaml.js) read as the annotation fields (annotations/fields.js), unknown fields ignored.
// A block attaches to the first statement below it -- package, import or rule -- and its scope defaults to that
// statement's (rule, or document for an entrypoint; package), an import's or a missing statement's being the
// scope errors. Package, document and subpackages annotations are declared once per path; rule annotations any
// number of times. Every error is OPA's: rego_parse_error, save a redeclared annotation, rego_type_error.
//
// Where they are kept, for L096-metadata: program.annotations is every annotation in module order as
// {annotation, scope, path, module, line, target} -- path the target's ground path (the package's, or the rule's
// ground prefix), target 'package' or 'rule', annotation the object rego.metadata.rule answers. Each rule's
// `annotations` holds its rule- and document-scoped annotation objects, each module's `annotations` its own
// entries of program.annotations.

import { CODES, compileErrors } from '../core/errors.js';
import { defineStage } from '../core/registry.js';
import { compareStrings } from '../core/value.js';
import { annotationOf } from './annotations/fields.js';
import { parseYaml, YamlError } from './annotations/yaml.js';

const SCOPES = ['rule', 'document', 'package', 'subpackages'];
const isMetadata = (c) => c.col === 1 && c.text.replace(/^#/, '').trimStart().startsWith('METADATA');

// The METADATA blocks of a module's comments: [{line, text}], text the YAML below the METADATA line.
function blocksOf(comments) {
  const blocks = [];
  for (let i = 0; i < comments.length;) {
    if (!isMetadata(comments[i])) { i++; continue; }
    let end = i + 1;
    while (end < comments.length && comments[end].col === 1
      && comments[end].line === comments[end - 1].line + 1 && !isMetadata(comments[end])) end++;
    const text = comments.slice(i + 1, end).map((c) => c.text.replace(/^# ?/, '')).join('\n');
    blocks.push({ line: comments[i].line, text });
    i = end;
  }
  return blocks;
}

// The line each statement of `module` starts on. Rules carry theirs; the package's and imports' are read off
// module.text, which starts at the package statement, by the first rule's line. A module with no rule gives the
// package a line below every block, so its blocks attach to the package.
function statementsOf(module) {
  const rules = module.rules ?? [];
  let cursor = 0;
  const relative = (text) => {
    const at = module.text.indexOf(text, cursor);
    if (at === -1) return null;
    cursor = at + text.length;
    return module.text.slice(0, at).split('\n').length - 1;
  };
  const importRel = (module.imports ?? []).map((imp) => relative(imp.text));
  const ruleRel = rules.map((rule) => relative(rule.text));
  const first = rules.findIndex((rule, i) => ruleRel[i] !== null);
  const packageLine = first === -1 ? Infinity : rules[first].line - ruleRel[first];
  const statements = [{ kind: 'package', line: packageLine }];
  (module.imports ?? []).forEach((imp, i) => {
    if (importRel[i] !== null && packageLine !== Infinity) statements.push({ kind: 'import', line: packageLine + importRel[i] });
  });
  rules.forEach((rule) => statements.push({ kind: 'rule', line: rule.line, rule }));
  return statements.sort((a, b) => a.line - b.line);
}

const packagePath = (module) => module.package.path.map((seg) => seg.value);

// A rule's ground path: its package, its name, and the ground segments of its head before the first unground one.
function rulePath(module, rule) {
  const path = [...packagePath(module), rule.ref.head.name];
  for (const seg of rule.ref.path) {
    if (seg.kind !== 'Scalar') break;
    path.push(seg.value);
  }
  return path;
}

function scopeError(annotation, target) {
  const { scope } = annotation;
  if (!SCOPES.includes(scope)) {
    return `invalid annotation scope '${scope}'. Use one of 'rule', 'document', 'package', or 'subpackages'`;
  }
  const want = scope === 'rule' || scope === 'document' ? 'rule' : 'package';
  if (target !== null && target.kind === want) return null;
  const have = target === null ? '' : ` (have ${target.kind})`;
  return `annotation scope '${scope}' must be applied to ${want}${have}`;
}

// One module's blocks read and attached: {entries, errors}, an entry per block that parsed.
function moduleAnnotations(module, index) {
  const statements = statementsOf(module);
  const entries = [];
  const errors = [];
  for (const block of blocksOf(module.comments ?? [])) {
    if (block.text.trim() === '') {
      errors.push({ code: CODES.parse, message: 'expected METADATA block, found whitespace' });
      continue;
    }
    let parsed;
    try {
      parsed = parseYaml(block.text);
    } catch (err) {
      if (!(err instanceof YamlError)) throw err;
      errors.push({ code: CODES.parse, message: err.message });
      continue;
    }
    const { annotation, errors: fieldErrors } = annotationOf(parsed.value, parsed.keyLines);
    for (const message of fieldErrors) errors.push({ code: CODES.parse, message });
    if (annotation === null || fieldErrors.length > 0) continue;
    const target = statements.find((stmt) => stmt.line > block.line) ?? null;
    if (annotation.scope === '') {
      if (target?.kind === 'rule') annotation.scope = annotation.entrypoint ? 'document' : 'rule';
      else if (target?.kind === 'package') annotation.scope = 'package';
      else if (target?.kind === 'import') annotation.scope = 'import';
    }
    const bad = scopeError(annotation, target);
    if (bad !== null) errors.push({ code: CODES.parse, message: bad });
    if (annotation.entrypoint && annotation.scope !== 'document' && annotation.scope !== 'package') {
      errors.push({
        code: CODES.parse,
        message: `annotation entrypoint applied to non-document or package scope '${annotation.scope}'`,
      });
    }
    if (bad !== null) continue;
    entries.push({
      annotation,
      scope: annotation.scope,
      path: target.kind === 'rule' ? rulePath(module, target.rule) : packagePath(module),
      module: index,
      line: block.line,
      target: target.kind,
      rule: target.rule ?? null,
    });
  }
  return { entries, errors };
}

// The redeclared errors: package once per package path, document and subpackages once per path between them.
function redeclared(entries) {
  const seen = new Map();
  const errors = [];
  for (const entry of entries) {
    if (entry.scope === 'rule') continue;
    const key = `${entry.scope === 'package' ? 'package' : 'path'}:${JSON.stringify(entry.path)}`;
    if (seen.has(key)) errors.push({ code: CODES.type, message: `${entry.scope} annotation redeclared` });
    else seen.set(key, entry);
  }
  return errors;
}

// Each rule's own annotations: its document-scoped ones (same module, same path) and the rule-scoped ones above
// it that no earlier rule of its path claimed, in module order.
function attachToRules(program, entries) {
  for (const module of program.modules) for (const rule of module.rules ?? []) rule.annotations = [];
  const claimed = new Set();
  const byModule = new Map();
  for (const entry of entries) {
    if (!byModule.has(entry.module)) byModule.set(entry.module, []);
    byModule.get(entry.module).push(entry);
  }
  for (const [index, own] of byModule) {
    const module = program.modules[index];
    for (const rule of module.rules ?? []) {
      const path = JSON.stringify(rulePath(module, rule));
      const mine = own.filter((e) => JSON.stringify(e.path) === path
        && (e.scope === 'document' || (e.scope === 'rule' && e.line < rule.line && !claimed.has(e))));
      const ruleScoped = mine.filter((e) => e.scope === 'rule');
      if (ruleScoped.length > 0) claimed.add(ruleScoped.at(-1));
      rule.annotations = mine
        .filter((e) => e.scope === 'document' || e === ruleScoped.at(-1))
        .map((e) => e.annotation);
    }
  }
}

/** parseAnnotations(program): the `annotations` stage: each METADATA block read and attached. */
export function parseAnnotations(program) {
  const order = program.modules.map((module, index) => ({ module, index, file: `module-${index}.rego` }));
  order.sort((a, b) => compareStrings(a.file, b.file));
  const entries = [];
  const errors = [];
  for (const { module, index } of order) {
    const read = moduleAnnotations(module, index);
    entries.push(...read.entries);
    errors.push(...read.errors);
    module.annotations = read.entries;
  }
  if (errors.length === 0) errors.push(...redeclared(entries));
  if (errors.length > 0) throw compileErrors(errors);
  program.annotations = entries;
  attachToRules(program, entries);
}

defineStage('annotations', parseAnnotations);
