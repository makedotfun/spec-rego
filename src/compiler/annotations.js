// L095-annotations: METADATA comment blocks (DESIGN.md "Compile stages"): the `annotations` stage reads each
// block that starts at column 1 with `# METADATA`, parses its YAML, checks the scope and entrypoint rules and
// the once-per-path rule for document/package/subpackages, and attaches the annotation to the package or rule
// statement that follows it. Attached annotations are kept on `program.annotations` as
// {scope, path, annotation, module, line, rule} for L096-metadata to read; `annotation` is the normalised
// object rego.metadata.* answers (scope filled in, authors and related_resources as objects, unknown fields
// dropped, as OPA's non-strict YAML unmarshal drops them). Errors are OPA's: a YAML or scope error is a
// rego_parse_error, a redeclared document/package/subpackages annotation a rego_type_error.

import { CODES, compileErrors } from '../core/errors.js';
import { defineStage } from '../core/registry.js';
import { YamlError, parseYaml } from './annotations/yaml.js';

const SCOPES = new Set(['rule', 'document', 'package', 'subpackages']);
const FIELDS = ['scope', 'title', 'description', 'authors', 'organizations', 'related_resources', 'schemas', 'entrypoint', 'compile', 'labels', 'custom'];

// The line the package sits on, recovered from module.text anchored on the first rule's line.
function packageLine(mod) {
  if (mod.rules.length === 0) {
    // No rule to anchor on: a block opening the file precedes the package.
    const first = mod.comments[0];
    return first && first.line === 1 && /^# METADATA\s*$/.test(first.text) ? Number.MAX_SAFE_INTEGER : 1;
  }
  const breaks = (s) => (s.match(/\r\n|\r|\n/g) || []).length;
  const ruleAt = mod.text.indexOf(mod.rules[0].text);
  if (ruleAt < 0) return 1;
  return mod.rules[0].line - breaks(mod.text.slice(0, ruleAt));
}

// Contiguous column-1 comment blocks whose first line is `# METADATA`.
function blocksOf(mod) {
  const blocks = [];
  let cur = null;
  for (const c of mod.comments) {
    if (c.col === 1 && /^# METADATA\s*$/.test(c.text)) {
      cur = { start: c.line, yaml: [] };
      blocks.push(cur);
    } else if (cur && c.col === 1 && c.line === cur.start + cur.yaml.length + 1) {
      cur.yaml.push({ text: c.text.replace(/^# ?/, ''), line: cur.yaml.length + 1 });
    } else {
      cur = null;
    }
  }
  return blocks;
}

const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function checkFields(raw, errors) {
  const bad = (f, want) => errors.push({
    code: CODES.parse,
    message: `yaml: unmarshal errors:\n  line 1: cannot unmarshal ${typeof raw[f]} into ${want}`,
  });
  for (const f of ['scope', 'title', 'description']) {
    if (raw[f] !== undefined && typeof raw[f] !== 'string') bad(f, 'string');
  }
  if (raw.entrypoint !== undefined && typeof raw.entrypoint !== 'boolean') bad('entrypoint', 'bool');
  for (const f of ['authors', 'organizations', 'related_resources', 'schemas']) {
    if (raw[f] !== undefined && !Array.isArray(raw[f])) bad(f, '[]interface {}');
  }
  for (const f of ['custom', 'labels', 'compile']) {
    if (raw[f] !== undefined && !isMap(raw[f])) bad(f, 'map[string]interface {}');
  }
}

function normaliseAuthors(list) {
  return list.map((a) => {
    if (typeof a === 'string') {
      const m = /^(.*?)\s*<([^>]*)>\s*$/.exec(a);
      if (m && m[1]) return { name: m[1], email: m[2] };
      if (m) return { email: m[2] };
      return { name: a };
    }
    if (isMap(a)) {
      const out = {};
      if (a.name !== undefined) out.name = a.name;
      if (a.email !== undefined) out.email = a.email;
      return out;
    }
    return a;
  });
}

function normaliseResources(list) {
  return list.map((r) => {
    if (typeof r === 'string') return { ref: r };
    if (isMap(r)) {
      const out = {};
      if (r.ref !== undefined) out.ref = r.ref;
      if (r.description !== undefined) out.description = r.description;
      return out;
    }
    return r;
  });
}

function normaliseSchemas(list) {
  return list.map((s) => {
    if (isMap(s) && Object.keys(s).length === 1) {
      const k = Object.keys(s)[0];
      return { target: k, definition: s[k] };
    }
    return s;
  });
}

function normalise(raw, scope) {
  const out = { scope };
  for (const f of FIELDS) {
    if (f === 'scope' || raw[f] === undefined) continue;
    if (f === 'authors' && Array.isArray(raw[f])) out[f] = normaliseAuthors(raw[f]);
    else if (f === 'related_resources' && Array.isArray(raw[f])) out[f] = normaliseResources(raw[f]);
    else if (f === 'schemas' && Array.isArray(raw[f])) out[f] = normaliseSchemas(raw[f]);
    else out[f] = raw[f];
  }
  return out;
}

const pathOf = (ref) => ref.path.map((s) => (s.kind === 'Scalar' ? s.value : null));
const rulePath = (mod, rule) => [...pathOf(mod.package), rule.ref.head.name, ...pathOf(rule.ref).filter((s) => s !== null)];

// The `annotations` stage: every METADATA block of every module, in file-name order.
export function parseAnnotations(program) {
  const errors = [];
  const attached = [];
  const seen = new Set();
  const order = program.modules.map((m, i) => i).sort((a, b) => (`module-${a}.rego` < `module-${b}.rego` ? -1 : 1));
  for (const mi of order) {
    const mod = program.modules[mi];
    const targets = [
      { line: packageLine(mod), kind: 'package', path: pathOf(mod.package), rule: null },
      ...mod.rules.map((rule) => ({ line: rule.line, kind: 'rule', path: rulePath(mod, rule), rule })),
    ].sort((a, b) => a.line - b.line);
    for (const block of blocksOf(mod)) {
      let raw;
      try {
        raw = parseYaml(block.yaml);
      } catch (e) {
        if (e instanceof YamlError) {
          errors.push({ code: CODES.parse, message: e.message });
          continue;
        }
        throw e;
      }
      if (raw === null) raw = {};
      if (!isMap(raw)) {
        errors.push({ code: CODES.parse, message: 'yaml: unmarshal errors:\n  line 1: cannot unmarshal into ast.rawAnnotation' });
        continue;
      }
      checkFields(raw, errors);
      const target = targets.find((t) => t.line > block.start + block.yaml.length);
      let scope = raw.scope;
      if (scope === undefined) {
        if (!target) scope = '';
        else if (target.kind === 'package') scope = 'package';
        else scope = raw.entrypoint === true ? 'document' : 'rule';
      }
      if (!SCOPES.has(scope)) {
        errors.push({ code: CODES.parse, message: `invalid annotation scope '${scope}'` });
        continue;
      }
      if (raw.entrypoint === true && scope !== 'document' && scope !== 'package') {
        errors.push({ code: CODES.parse, message: `annotation entrypoint applied to non-document or package scope '${scope}'` });
        continue;
      }
      if (!target) continue;
      const path = scope === 'package' || scope === 'subpackages' ? pathOf(mod.package) : target.path;
      if (scope !== 'rule') {
        const key = `${scope}:${JSON.stringify(path)}`;
        if (seen.has(key)) {
          errors.push({ code: CODES.type, message: `${scope} annotation redeclared` });
          continue;
        }
        seen.add(key);
      }
      attached.push({ scope, path, annotation: normalise(raw, scope), module: mi, line: block.start, rule: target.kind === 'rule' ? target.rule : null });
    }
  }
  if (errors.length > 0) throw compileErrors(errors);
  program.annotations = attached;
  return program;
}

defineStage('annotations', parseAnnotations);
