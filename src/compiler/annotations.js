// L095-annotations: METADATA comment blocks: their YAML, scopes and placement,
// the annotation errors (DESIGN.md "Compile stages" and "Leaves"). A block is a
// run of comments at column 1 whose first is `# METADATA`; the rest is YAML.
// OPA reads them as it parses, so a malformed block is a rego_parse_error, and
// it is reported ahead of any compile stage's error (onStageError below). The
// annotation is attached to its module (package and subpackages scopes) or to
// the rule it precedes (rule and document scopes), with its scope filled in:
// the following statement's when omitted, document for an entrypoint rule.

import { onStageError } from '../core/compile.js';
import { CODES, compileErrors } from '../core/errors.js';
import { defineStage } from '../core/registry.js';
import { parseYaml } from './annotations/yaml.js';

const SCOPES = new Set(['rule', 'document', 'package', 'subpackages']);
const FIELDS = new Set([
  'scope', 'title', 'description', 'authors', 'organizations', 'related_resources',
  'schemas', 'custom', 'entrypoint', 'compile',
]);
const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const typeOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);

function checkString(a, field, errors) {
  if (a[field] !== undefined && typeof a[field] !== 'string') {
    errors.push(`annotation ${field} must be a string, got ${typeOf(a[field])}`);
  }
}

// A list of names or of maps holding `key` (authors, organizations,
// related_resources): OPA writes a bare string as a map of that one field.
function checkNamed(a, field, key, allowed, errors) {
  if (a[field] === undefined) return;
  if (!Array.isArray(a[field])) {
    errors.push(`annotation ${field} must be a list, got ${typeOf(a[field])}`);
    return;
  }
  a[field] = a[field].map((item) => {
    if (typeof item === 'string') return { [key]: item };
    if (!isMap(item)) {
      errors.push(`annotation ${field} entries must be strings or maps, got ${typeOf(item)}`);
      return item;
    }
    for (const k of Object.keys(item)) {
      if (!allowed.includes(k)) errors.push(`annotation ${field} field ${k} is not recognized`);
      else if (typeof item[k] !== 'string') errors.push(`annotation ${field} ${k} must be a string`);
    }
    if (item[key] === undefined) errors.push(`annotation ${field} entries must have a ${key}`);
    return item;
  });
}

function checkSchemas(a, errors) {
  if (a.schemas === undefined) return;
  if (!Array.isArray(a.schemas)) {
    errors.push(`annotation schemas must be a list, got ${typeOf(a.schemas)}`);
    return;
  }
  for (const item of a.schemas) {
    if (!isMap(item) || Object.keys(item).length !== 1) {
      errors.push('annotation schemas entries must be a map of one path to a schema');
      continue;
    }
    const [path, definition] = Object.entries(item)[0];
    if (!/^(input|data)(\.|$)/.test(path)) errors.push(`annotation schemas path ${path} must start with input or data`);
    if (typeof definition !== 'string' && !isMap(definition)) {
      errors.push('annotation schemas definition must be a schema ref or an inline schema');
    }
  }
}

function checkCompile(a, errors) {
  if (a.compile === undefined) return;
  if (!isMap(a.compile)) {
    errors.push(`annotation compile must be a map, got ${typeOf(a.compile)}`);
    return;
  }
  for (const [k, v] of Object.entries(a.compile)) {
    if (k !== 'unknowns') errors.push(`annotation compile field ${k} is not recognized`);
    else if (!Array.isArray(v) || v.some((x) => typeof x !== 'string')) {
      errors.push('annotation compile.unknowns must be a list of strings');
    }
  }
}

// The fields of one parsed block checked, and its lists normalized in place.
function checkFields(a, errors) {
  for (const k of Object.keys(a)) if (!FIELDS.has(k)) errors.push(`annotation field ${k} is not recognized`);
  if (a.scope !== undefined && !SCOPES.has(a.scope)) errors.push(`invalid annotation scope '${a.scope}'`);
  checkString(a, 'title', errors);
  checkString(a, 'description', errors);
  checkNamed(a, 'authors', 'name', ['name', 'email'], errors);
  checkNamed(a, 'organizations', 'name', ['name', 'url'], errors);
  checkNamed(a, 'related_resources', 'ref', ['ref', 'description'], errors);
  checkSchemas(a, errors);
  checkCompile(a, errors);
  if (a.custom !== undefined && !isMap(a.custom)) errors.push(`annotation custom must be a map, got ${typeOf(a.custom)}`);
  if (a.entrypoint !== undefined && typeof a.entrypoint !== 'boolean') {
    errors.push(`annotation entrypoint must be a boolean, got ${typeOf(a.entrypoint)}`);
  }
}

// Every METADATA block of `module`: {raw, line, end, beforePackage}. The AST
// keeps no package line, so a block is read as the package's when it opens the
// module (line 1) or the module has no rule for it to precede.
function blocksOf(module) {
  const comments = module.comments ?? [];
  const blocks = [];
  for (let i = 0; i < comments.length; i++) {
    const head = comments[i];
    if (head.col !== 1 || head.text.trimEnd() !== '# METADATA') continue;
    const raw = [];
    let end = head.line;
    let j = i + 1;
    while (j < comments.length && comments[j].col === 1 && comments[j].line === end + 1
      && comments[j].text.trimEnd() !== '# METADATA') {
      raw.push(comments[j].text.replace(/^# ?/, ''));
      end = comments[j].line;
      j++;
    }
    blocks.push({ raw, line: head.line, end, beforePackage: head.line === 1 || module.rules.length === 0 });
    i = j - 1;
  }
  return blocks;
}

const packagePath = (module) => module.package.path.map((s) => s.value);
const rulePath = (module, rule) => [
  ...packagePath(module),
  rule.ref.head.name,
  ...rule.ref.path.filter((s) => s.kind === 'Scalar').map((s) => s.value),
];

// One block read and attached; its errors pushed to `errors` ({code, message}).
function attach(module, block, errors, seen) {
  const yamlErrors = [];
  const parsed = parseYaml(block.raw, yamlErrors);
  for (const message of yamlErrors) errors.push({ code: CODES.parse, message });
  if (yamlErrors.length > 0) return;
  if (parsed === null) {
    errors.push({ code: CODES.parse, message: 'expected METADATA block, found whitespace' });
    return;
  }
  if (!isMap(parsed)) {
    errors.push({ code: CODES.parse, message: `annotation must be a map, got ${typeOf(parsed)}` });
    return;
  }
  const a = parsed;
  const fieldErrors = [];
  checkFields(a, fieldErrors);
  for (const message of fieldErrors) errors.push({ code: CODES.parse, message });
  if (fieldErrors.length > 0) return;

  const nextRule = module.rules.find((r) => r.line > block.end);
  if (a.scope === undefined) {
    a.scope = block.beforePackage ? 'package' : a.entrypoint === true ? 'document' : 'rule';
  }
  if (a.entrypoint === true && a.scope === 'subpackages') {
    errors.push({ code: CODES.parse, message: `annotation entrypoint applied to non-rule or package scope '${a.scope}'` });
    return;
  }
  if ((a.scope === 'rule' || a.scope === 'document') && nextRule === undefined) {
    errors.push({ code: CODES.parse, message: `annotation with scope ${a.scope} must be placed before a rule` });
    return;
  }
  if (a.scope === 'package' || a.scope === 'subpackages') {
    a.path = packagePath(module);
    module.annotations.push(a);
  } else {
    a.path = rulePath(module, nextRule);
    nextRule.annotations.push(a);
  }
  if (a.scope !== 'rule') {
    const key = `${a.scope}:${JSON.stringify(a.path)}`;
    if (seen.has(key)) {
      errors.push({ code: CODES.compile, message: `annotations with scope ${a.scope} must be unique for ${a.path.join('.')}` });
    }
    seen.add(key);
  }
}

function collect(program) {
  const errors = [];
  const seen = new Set();
  for (const module of program.modules) {
    module.annotations = [];
    for (const rule of module.rules) rule.annotations = [];
    for (const block of blocksOf(module)) attach(module, block, errors, seen);
  }
  return errors;
}

/** parseAnnotations(program): the `annotations` stage. */
export function parseAnnotations(program) {
  const errors = collect(program);
  if (errors.length > 0) throw compileErrors(errors);
  return program;
}

defineStage('annotations', parseAnnotations);

// OPA parses annotations with the module, before any compile stage: a malformed
// block is reported ahead of an earlier stage's error.
onStageError((stage, error, program) => {
  if (stage === 'annotations' || error?.code === CODES.parse) return false;
  const errors = collect(program).filter((e) => e.code === CODES.parse);
  if (errors.length > 0) throw compileErrors(errors);
  return false;
});
