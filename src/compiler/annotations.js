// L095-annotations: METADATA comment blocks: their YAML, scopes and placement, the annotation
// errors. Its row is in DESIGN.md "Leaves".
//
// A block is a `# METADATA` comment at column 1 and the comment lines that follow it; it attaches
// to the next statement (package, import or rule), however many blank lines intervene. The YAML
// must be a mapping; `scope` defaults to the target's kind and must be one of rule, document,
// package, subpackages, applied to a rule (rule, document) or the package (package, subpackages).
// Field types are OPA's: entrypoint a boolean (and, when true, not at subpackages scope), title
// and description strings, authors a list of strings or maps, organizations a list,
// related_resources a list of strings or maps with a string `ref`, schemas a list of maps,
// compile, custom and labels maps. Unknown fields are kept, not refused. A second package or
// document annotation for the same target is the type error `... annotation redeclared`.
// Parsed annotations are attached to their module and rule for L096-metadata.

import { CODES, regoError } from '../core/errors.js';
import { defineStage } from '../core/registry.js';
import { parseYaml } from './annotations/yaml.js';

const SCOPES = ['rule', 'document', 'package', 'subpackages'];
const refuse = (message) => {
  throw regoError(CODES.parse, message);
};

// The METADATA blocks of `module`: [{line, endLine, text}] with the YAML text of each.
function blocksOf(module) {
  const blocks = [];
  const comments = module.comments ?? [];
  for (let i = 0; i < comments.length; i += 1) {
    const c = comments[i];
    if (c.col !== 1 || !/^#\s*METADATA\b/.test(c.text)) continue;
    const lines = [];
    let j = i + 1;
    while (j < comments.length && comments[j].line === comments[j - 1].line + 1 && comments[j].col === 1) {
      if (/^#\s*METADATA\b/.test(comments[j].text)) break;
      lines.push(comments[j].text.replace(/^# ?/, ''));
      j += 1;
    }
    blocks.push({ line: c.line, endLine: comments[j - 1].line, text: lines.join('\n') });
    i = j - 1;
  }
  return blocks;
}

// The line of the package statement: module.text starts at it and ends at the last rule, whose
// line the parser kept.
function packageLine(module) {
  const textLines = module.text.split('\n').length;
  const last = module.rules.at(-1);
  if (last === undefined) return 1;
  let end = last.line + last.text.split('\n').length - 1;
  for (let e = last.else; e !== null && e !== undefined; e = e.else) end += e.text.split('\n').length;
  return Math.max(1, end - textLines + 1);
}

// The statements a block can attach to, in line order: [{kind, line, rule}].
function statementsOf(module) {
  const base = packageLine(module);
  const stmts = [{ kind: 'package', line: base, rule: null }];
  let importIdx = 0;
  module.text.split('\n').forEach((line, idx) => {
    if (/^import\s/.test(line) && importIdx < (module.imports ?? []).length) {
      stmts.push({ kind: 'import', line: base + idx, rule: null });
      importIdx += 1;
    }
  });
  for (const rule of module.rules) stmts.push({ kind: 'rule', line: rule.line, rule });
  return stmts.sort((a, b) => a.line - b.line);
}

const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isScalarText = (v) => typeof v === 'string' || typeof v === 'number';

function checkListOf(fields, name, itemOk, what) {
  const v = fields[name];
  if (v === undefined || v === null) return;
  if (!Array.isArray(v)) refuse(`yaml: cannot unmarshal into []interface {} for ${name}`);
  for (const item of v) if (!itemOk(item)) refuse(`invalid ${what} definition: invalid value type`);
}

function checkFields(fields) {
  for (const name of ['title', 'description']) {
    const v = fields[name];
    if (v !== undefined && v !== null && !isScalarText(v)) refuse(`yaml: cannot unmarshal into string for ${name}`);
  }
  if (fields.entrypoint !== undefined && typeof fields.entrypoint !== 'boolean') {
    refuse('yaml: cannot unmarshal into bool for entrypoint');
  }
  checkListOf(fields, 'authors', (a) => typeof a === 'string' || isMap(a), 'author');
  checkListOf(fields, 'organizations', (a) => isScalarText(a), 'organization');
  checkListOf(
    fields,
    'related_resources',
    (r) => typeof r === 'string' || (isMap(r) && typeof r.ref === 'string'),
    'related-resource',
  );
  checkListOf(fields, 'schemas', (s) => isMap(s), 'schema');
  for (const name of ['compile', 'custom', 'labels']) {
    const v = fields[name];
    if (v !== undefined && v !== null && !isMap(v)) refuse(`yaml: cannot unmarshal into map for ${name}`);
  }
}

const SCHEMA_TYPES = ['array', 'boolean', 'integer', 'number', 'null', 'object', 'string'];

// A schema definition's `type` values, checked as OPA compiles the schema.
function checkSchemaTypes(value) {
  if (Array.isArray(value)) {
    value.forEach(checkSchemaTypes);
    return;
  }
  if (!isMap(value)) return;
  if (typeof value.type === 'string' && !SCHEMA_TYPES.includes(value.type)) {
    throw regoError(CODES.type, `unable to compile the schema: has a primitive type that is NOT VALID -- given: /${value.type}/`);
  }
  Object.values(value).forEach(checkSchemaTypes);
}

function parseBlock(block) {
  if (block.text.trim() === '') refuse('expected METADATA block, found whitespace');
  let fields;
  try {
    fields = parseYaml(block.text);
  } catch (e) {
    refuse(e.message);
  }
  if (!isMap(fields)) refuse('yaml: cannot unmarshal into ast.rawAnnotation');
  return fields;
}

function scopeOf(fields, target) {
  const scope = fields.scope ?? target.kind;
  if (typeof scope !== 'string' || !SCOPES.includes(scope)) {
    refuse(`invalid annotation scope '${scope}'. Use one of 'rule', 'document', 'package', or 'subpackages'`);
  }
  const wants = scope === 'rule' || scope === 'document' ? 'rule' : 'package';
  if (target.kind !== wants) refuse(`annotation scope '${scope}' must be applied to ${wants} (have ${target.kind})`);
  if (fields.entrypoint === true && scope === 'subpackages') {
    refuse("annotation entrypoint applied to non-document or package scope 'subpackages'");
  }
  return scope;
}

const packageKey = (module) => module.package.path.map((s) => s.value).join('.');

/** parseAnnotations(program): the `annotations` stage: each METADATA block read and attached. */
export function parseAnnotations(program) {
  const seen = new Set();
  for (const module of program.modules) {
    module.annotations = [];
    const stmts = statementsOf(module);
    for (const block of blocksOf(module)) {
      const target = stmts.find((s) => s.line > block.endLine) ?? { kind: '', line: Infinity, rule: null };
      const fields = parseBlock(block);
      checkFields(fields);
      const scope = scopeOf(fields, target);
      for (const schema of fields.schemas ?? []) checkSchemaTypes(schema);
      const annotation = { scope, fields, line: block.line, target: target.kind, ruleName: target.rule?.ref.head.name ?? null };
      if (scope === 'package' || scope === 'document') {
        const key = scope === 'package'
          ? `package:${packageKey(module)}`
          : `document:${packageKey(module)}.${target.rule.ref.head.name}`;
        if (seen.has(key)) throw regoError(CODES.type, `${scope} annotation redeclared`);
        seen.add(key);
      }
      module.annotations.push(annotation);
      if (target.rule !== null) (target.rule.annotations ??= []).push(annotation);
    }
  }
}

defineStage('annotations', parseAnnotations);
