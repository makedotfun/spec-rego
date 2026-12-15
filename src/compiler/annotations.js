// L095-annotations: METADATA comment blocks: their YAML, scopes and placement, the annotation errors. Its row is
// in DESIGN.md "Leaves".
//
// A METADATA block is a comment line "# METADATA" followed by comment lines holding YAML (the "#" and one
// following space stripped), attached to the package or rule on the very next line. The YAML is the annotation
// mapping OPA documents: title, description, authors, organizations, related_resources, schemas, entrypoint,
// scope and custom. Authors, organizations and related resources may be plain strings, read as {name}, {name}
// and {ref}; schemas is a list of {input, definition} mappings whose values are schema references or inline
// schemas. Scope is rule, document, package or subpackages; it defaults to rule above a rule and package above
// the package, and a scope that does not fit its placement (rule/document on the package, package/subpackages
// on a rule) is a compile error, as are an unknown field, a field of the wrong shape, invalid YAML and a block
// attached to nothing. Parsed annotations attach as `rule.annotations` (rule and document scope) and
// `module.annotations` (package and subpackages scope), each a plain object with its scope filled in, for
// rego.metadata.rule / chain (L096) to read. Errors are rego_compile_error, collected over all modules in
// source order.

import { CODES, compileErrors } from '../core/errors.js';
import { defineStage } from '../core/registry.js';

const SCOPES = ['rule', 'document', 'package', 'subpackages'];
const FIELDS = new Set(['title', 'description', 'authors', 'organizations', 'related_resources', 'schemas', 'entrypoint', 'scope', 'custom']);

/** A YAML scalar: quoted string, boolean, null, number, flow collection, or plain string. */
function scalar(text) {
  const t = text.trim();
  if (t.startsWith('"') && t.endsWith('"') && t.length >= 2) {
    try { return JSON.parse(t); } catch { throw new Error(`invalid YAML: ${text}`); }
  }
  if (t.startsWith("'") && t.endsWith("'") && t.length >= 2) return t.slice(1, -1).replace(/''/g, "'");
  if (t === 'true' || t === 'True') return true;
  if (t === 'false' || t === 'False') return false;
  if (t === 'null' || t === '~' || t === '') return null;
  if (/^-?\d+$/.test(t)) return Number(t);
  if (/^-?(\d+\.\d*|\.\d+)([eE][-+]?\d+)?$/.test(t)) return Number(t);
  if (t.startsWith('[') && t.endsWith(']')) {
    const inner = t.slice(1, -1).trim();
    return inner === '' ? [] : splitFlow(inner).map(scalar);
  }
  if (t.startsWith('{') && t.endsWith('}')) {
    const inner = t.slice(1, -1).trim();
    const out = {};
    if (inner !== '') {
      for (const part of splitFlow(inner)) {
        const i = part.indexOf(':');
        if (i < 0) throw new Error(`invalid YAML: ${text}`);
        out[scalar(part.slice(0, i))] = scalar(part.slice(i + 1));
      }
    }
    return out;
  }
  return t;
}

/** Flow items split at top-level commas. */
function splitFlow(text) {
  const parts = [];
  let depth = 0;
  let start = 0;
  let quote = null;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote !== null) { if (c === quote) quote = null; }
    else if (c === '"' || c === "'") quote = c;
    else if (c === '[' || c === '{') depth++;
    else if (c === ']' || c === '}') depth--;
    else if (c === ',' && depth === 0) { parts.push(text.slice(start, i)); start = i + 1; }
  }
  parts.push(text.slice(start));
  return parts.map((p) => p.trim());
}

/**
 * The YAML value of `lines` ({indent, text} rows, blanks dropped): a mapping, a sequence, or a scalar, by
 * indentation. Throws Error with an "invalid YAML" message on anything outside that subset.
 */
function parseYaml(lines, pos, indent) {
  if (pos.i >= lines.length || lines[pos.i].indent < indent) return null;
  const first = lines[pos.i];
  if (first.text === '-' || first.text.startsWith('- ')) {
    const out = [];
    while (pos.i < lines.length && lines[pos.i].indent === indent
      && (lines[pos.i].text === '-' || lines[pos.i].text.startsWith('- '))) {
      const rest = lines[pos.i].text.slice(1).trim();
      if (rest === '') {
        pos.i++;
        out.push(parseYaml(lines, pos, indent + 1));
      } else if (/^[^:\s][^:]*:(\s|$)/.test(rest) && !rest.startsWith('"') && !rest.startsWith("'")) {
        // "- key: value" opens a mapping whose rows align under the key.
        lines[pos.i] = { indent: indent + 2, text: rest };
        out.push(parseYaml(lines, pos, indent + 2));
      } else {
        pos.i++;
        out.push(scalar(rest));
      }
    }
    return out;
  }
  if (/^[^:\s][^:]*:(\s|$)/.test(first.text) && !first.text.startsWith('"') && !first.text.startsWith("'")) {
    const out = {};
    while (pos.i < lines.length && lines[pos.i].indent === indent) {
      const row = lines[pos.i].text;
      const colon = row.indexOf(':');
      if (colon < 0) throw new Error(`invalid YAML: ${row}`);
      const key = row.slice(0, colon).trim();
      const rest = row.slice(colon + 1).trim();
      pos.i++;
      if (rest === '|' || rest === '>' || rest === '|-' || rest === '>-') {
        const block = [];
        while (pos.i < lines.length && lines[pos.i].indent > indent) block.push(lines[pos.i++].text);
        out[key] = block.join(rest.startsWith('>') ? ' ' : '\n') + (rest.endsWith('-') ? '' : '\n');
      } else if (rest !== '') {
        out[key] = scalar(rest);
      } else if (pos.i < lines.length && lines[pos.i].indent > indent) {
        out[key] = parseYaml(lines, pos, lines[pos.i].indent);
      } else if (pos.i < lines.length && lines[pos.i].indent === indent
        && (lines[pos.i].text === '-' || lines[pos.i].text.startsWith('- '))) {
        out[key] = parseYaml(lines, pos, indent);
      } else {
        out[key] = null;
      }
    }
    return out;
  }
  pos.i++;
  return scalar(first.text);
}

/** The annotation object of one block's YAML rows, or throws Error with OPA's message. */
function annotationOf(rows) {
  const lines = rows
    .map((text) => ({ indent: text.length - text.trimStart().length, text: text.trim() }))
    .filter((row) => row.text !== '' && !row.text.startsWith('#'));
  if (lines.length === 0) throw new Error('annotation is empty');
  const pos = { i: 0 };
  const value = parseYaml(lines, pos, lines[0].indent);
  if (pos.i < lines.length) throw new Error(`invalid YAML: ${lines[pos.i].text}`);
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('annotation must be a mapping');
  }
  for (const key of Object.keys(value)) {
    if (!FIELDS.has(key)) throw new Error(`annotation has unknown field "${key}"`);
  }
  const out = {};
  for (const field of ['title', 'description']) {
    if (value[field] !== undefined) {
      if (typeof value[field] !== 'string') throw new Error(`annotation ${field} must be a string`);
      out[field] = value[field];
    }
  }
  const named = (field, key, extra) => {
    if (value[field] === undefined) return;
    if (!Array.isArray(value[field])) throw new Error(`annotation ${field} must be a list`);
    out[field] = value[field].map((item) => {
      if (typeof item === 'string') return { [key]: item };
      if (item === null || typeof item !== 'object' || Array.isArray(item)) {
        throw new Error(`annotation ${field} entries must be strings or mappings`);
      }
      const entry = {};
      for (const k of [key, ...extra]) if (item[k] !== undefined) entry[k] = item[k];
      return entry;
    });
  };
  named('authors', 'name', ['email']);
  named('organizations', 'name', ['url']);
  named('related_resources', 'ref', ['description']);
  if (value.schemas !== undefined) {
    if (!Array.isArray(value.schemas)) throw new Error('annotation schemas must be a list');
    out.schemas = value.schemas.map((item) => {
      if (item === null || typeof item !== 'object' || Array.isArray(item)) {
        throw new Error('annotation schemas entries must be mappings');
      }
      const entry = {};
      if (item.input !== undefined) entry.input = item.input;
      if (item.definition !== undefined) entry.definition = item.definition;
      return entry;
    });
  }
  if (value.entrypoint !== undefined) {
    if (typeof value.entrypoint !== 'boolean') throw new Error('annotation entrypoint must be a boolean');
    out.entrypoint = value.entrypoint;
  }
  if (value.scope !== undefined) {
    if (!SCOPES.includes(value.scope)) {
      throw new Error(`annotation scope must be one of {${SCOPES.join(', ')}}, got "${value.scope}"`);
    }
    out.scope = value.scope;
  }
  if (value.custom !== undefined) {
    if (value.custom === null || typeof value.custom !== 'object' || Array.isArray(value.custom)) {
      throw new Error('annotation custom must be a mapping');
    }
    out.custom = value.custom;
  }
  return out;
}

/** The METADATA blocks of a module's comments: [{rows, endLine}] in source order. */
function blocksOf(module) {
  const blocks = [];
  let current = null;
  for (const comment of module.comments ?? []) {
    const text = comment.text.replace(/^# ?/, '');
    if (/^METADATA\s*$/.test(text.trim())) {
      current = { rows: [], endLine: comment.line };
      blocks.push(current);
    } else if (current !== null && comment.line === current.endLine + 1) {
      current.rows.push(text);
      current.endLine = comment.line;
    } else {
      current = null;
    }
  }
  return blocks;
}

/** One module's blocks read and attached; its errors appended to `errors`. */
function attach(module, errors) {
  module.annotations = [];
  for (const rule of module.rules) rule.annotations = [];
  const firstRuleLine = module.rules.length > 0 ? Math.min(...module.rules.map((r) => r.line)) : Infinity;
  for (const block of blocksOf(module)) {
    let annot;
    try {
      annot = annotationOf(block.rows);
    } catch (e) {
      errors.push(e.message);
      continue;
    }
    const rule = module.rules.find((r) => r.line === block.endLine + 1);
    if (rule !== undefined) {
      annot.scope = annot.scope ?? 'rule';
      if (annot.scope === 'package' || annot.scope === 'subpackages') {
        errors.push(`annotation scope "${annot.scope}" is invalid for a rule annotation`);
        continue;
      }
      rule.annotations.push(annot);
    } else if (block.endLine < firstRuleLine) {
      annot.scope = annot.scope ?? 'package';
      if (annot.scope === 'rule' || annot.scope === 'document') {
        errors.push(`annotation scope "${annot.scope}" is invalid for a package annotation`);
        continue;
      }
      module.annotations.push(annot);
    } else {
      errors.push('annotations must be attached to a rule or package');
    }
  }
}

// parseAnnotations(program): the `annotations` stage: each METADATA block read and attached to its rule, package or
// document.
export function parseAnnotations(program) {
  const errors = [];
  for (const module of program.modules) attach(module, errors);
  if (errors.length > 0) {
    throw compileErrors(errors.map((message) => ({ code: CODES.compile, message })));
  }
}

defineStage('annotations', parseAnnotations);
