// L095-annotations: a parsed METADATA mapping read as OPA's rawAnnotation (v1/ast/parser.go): the known fields
// converted, unknown fields ignored as yaml.Unmarshal ignores them, and the field errors in OPA's words. The
// annotation kept is the object rego.metadata.rule answers (Annotations.toTerm): empty fields left out, schemas'
// paths as segment arrays, custom, labels and schema definitions as Rego values.

import { arrayOf, objectOf } from '../../core/value.js';
import { yamlQuote, yamlTag } from './yaml.js';

const unmarshal = (line, value, into) => {
  const quoted = Array.isArray(value) || value instanceof Map ? '' : ` ${yamlQuote(value)}`;
  return `yaml: unmarshal errors:\n  line ${line}: cannot unmarshal ${yamlTag(value)}${quoted} into ${into}`;
};

// A YAML value as a Rego value; a mapping key that is no string is OPA's convertYAMLMapKeyTypes error.
export function regoValue(v, path = []) {
  if (Array.isArray(v)) return arrayOf(v.map((item, i) => regoValue(item, [...path, String(i)])));
  if (v instanceof Map) {
    const pairs = [];
    for (const [k, item] of v) {
      if (typeof k !== 'string') throw new Error(`invalid map key type(s): ${path.join('/')}`);
      pairs.push([k, regoValue(item, [...path, k])]);
    }
    return objectOf(pairs);
  }
  return v;
}

// Go's %v of a YAML value, as the author and related-resource errors quote it.
function goText(v) {
  if (v instanceof Map) return `map[${[...v].map(([k, item]) => `${goText(k)}:${goText(item)}`).join(' ')}]`;
  if (Array.isArray(v)) return `[${v.map(goText).join(' ')}]`;
  return v === null ? '<nil>' : String(v.text ?? v);
}

const safeString = (map, key) => (typeof map.get(key) === 'string' ? map.get(key).trim() : '');

function authorOf(v) {
  if (typeof v === 'string') {
    const parts = v.split(/\s+/).filter(Boolean);
    if (parts.length === 0) throw new Error('author is an empty string');
    const last = parts.at(-1);
    const email = last.length >= 2 && last.startsWith('<') && last.endsWith('>') ? last.slice(1, -1) : '';
    const name = (email === '' && !(last.startsWith('<') && last.endsWith('>')) ? parts : parts.slice(0, -1)).join(' ');
    return { ...(name === '' ? {} : { name }), ...(email === '' ? {} : { email }) };
  }
  if (v instanceof Map) {
    const name = safeString(v, 'name');
    const email = safeString(v, 'email');
    if (name === '' && email === '') throw new Error("'name' and/or 'email' values required in object");
    return { ...(name === '' ? {} : { name }), ...(email === '' ? {} : { email }) };
  }
  throw new Error('invalid value type, must be string or map');
}

function relatedOf(v) {
  if (typeof v === 'string' && v !== '') return { ref: v };
  if (typeof v === 'string') throw new Error('ref URL may not be empty string');
  if (v instanceof Map) {
    const ref = safeString(v, 'ref');
    const description = safeString(v, 'description');
    if (ref === '') throw new Error("'ref' value required in object");
    return { ref, ...(description === '' ? {} : { description }) };
  }
  throw new Error('invalid value type, must be string or map');
}

const IDENT = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

// A ref as its segment array (`data.x["y"]` is ["data", "x", "y"]), or null where OPA's ParseRef refuses it.
export function refPath(text) {
  if (typeof text !== 'string') return null;
  const parts = [];
  let rest = text.trim();
  const head = /^[a-zA-Z_][a-zA-Z0-9_]*/.exec(rest);
  if (head === null) return null;
  parts.push(head[0]);
  rest = rest.slice(head[0].length);
  while (rest !== '') {
    const dot = /^\.([a-zA-Z_][a-zA-Z0-9_]*)/.exec(rest);
    const bracket = /^\[\s*("(?:[^"\\]|\\.)*"|-?[0-9]+(?:\.[0-9]+)?)\s*\]/.exec(rest);
    if (dot !== null) { parts.push(dot[1]); rest = rest.slice(dot[0].length); }
    else if (bracket !== null) {
      parts.push(bracket[1].startsWith('"') ? JSON.parse(bracket[1]) : Number(bracket[1]));
      rest = rest.slice(bracket[0].length);
    } else return null;
  }
  return parts;
}

function schemaOf(pair) {
  if (!(pair instanceof Map) || pair.size === 0) throw new Error('invalid document reference');
  const [key, value] = [...pair][0];
  const path = refPath(key);
  if (path === null) throw new Error('invalid document reference');
  if (typeof value === 'string') {
    const schema = refPath(value);
    if (schema === null || schema[0] !== 'schema') throw new Error('invalid schema reference');
    return { path, schema };
  }
  if (value instanceof Map) {
    try {
      return { path, definition: regoValue(value) };
    } catch (err) {
      throw new Error(`invalid schema definition: ${err.message}`);
    }
  }
  throw new Error(`invalid schema declaration for path ${JSON.stringify(key)}`);
}

function compileOf(map) {
  const out = {};
  const unknowns = map.get('unknowns');
  if (Array.isArray(unknowns)) {
    out.unknowns = unknowns.map((u) => {
      if (typeof u !== 'string') return null;
      const path = refPath(u);
      if (path === null) throw new Error(`invalid unknowns element ${JSON.stringify(u)}: rego_parse_error: unexpected token`);
      return path;
    });
  }
  const mask = map.get('mask_rule');
  if (typeof mask === 'string') {
    const path = IDENT.test(mask) ? [mask] : refPath(mask);
    if (path === null) throw new Error(`invalid mask_rule annotation ${JSON.stringify(mask)}: rego_parse_error: unexpected token`);
    out.mask_rule = path;
  }
  return out;
}

function stringField(raw, keyLines, key, into, errors) {
  const v = raw.get(key);
  if (v === undefined || v === null) return '';
  if (typeof v !== 'string') { errors.push(unmarshal(keyLines.get(key) ?? 1, v, into)); return ''; }
  return v;
}

function listField(raw, keyLines, key, into, errors, convert) {
  const v = raw.get(key);
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) { errors.push(unmarshal(keyLines.get(key) ?? 1, v, into)); return []; }
  const out = [];
  for (const item of v) {
    try {
      out.push(convert(item));
    } catch (err) {
      errors.push(err.message);
      return [];
    }
  }
  return out;
}

function mapField(raw, keyLines, key, a, errors) {
  const v = raw.get(key);
  if (v === undefined || v === null) return;
  if (!(v instanceof Map)) { errors.push(unmarshal(keyLines.get(key) ?? 1, v, 'map[string]interface {}')); return; }
  try {
    const converted = key === 'compile' ? compileOf(v) : regoValue(v);
    if (key !== 'compile' || Object.keys(converted).length > 0) a[key] = converted;
  } catch (err) {
    errors.push(err.message);
  }
}

/**
 * annotationOf(raw, keyLines): {annotation, errors} -- the annotation object (scope not yet defaulted) and every
 * field error message, in OPA's order. A raw value that is no mapping is the unmarshal error alone.
 */
export function annotationOf(raw, keyLines) {
  if (!(raw instanceof Map)) {
    return { annotation: null, errors: [unmarshal(1, raw, 'ast.rawAnnotation')] };
  }
  const errors = [];
  const a = {};
  a.scope = stringField(raw, keyLines, 'scope', 'string', errors);
  const title = stringField(raw, keyLines, 'title', 'string', errors);
  if (title !== '') a.title = title;
  const entrypoint = raw.get('entrypoint');
  if (entrypoint !== undefined && entrypoint !== null && typeof entrypoint !== 'boolean') {
    errors.push(unmarshal(keyLines.get('entrypoint') ?? 1, entrypoint, 'bool'));
  } else if (entrypoint === true) a.entrypoint = true;
  const description = stringField(raw, keyLines, 'description', 'string', errors);
  if (description !== '') a.description = description;
  const organizations = listField(raw, keyLines, 'organizations', '[]string', errors, (item) => {
    if (typeof item !== 'string') throw new Error(unmarshal(keyLines.get('organizations') ?? 1, item, 'string'));
    return item;
  });
  if (organizations.length > 0) a.organizations = organizations;
  const related = listField(raw, keyLines, 'related_resources', '[]interface {}', errors, (item) => {
    try { return relatedOf(item); } catch (err) { throw new Error(`invalid related-resource definition ${goText(item)}: ${err.message}`); }
  });
  if (related.length > 0) a.related_resources = related;
  const authors = listField(raw, keyLines, 'authors', '[]interface {}', errors, (item) => {
    try { return authorOf(item); } catch (err) { throw new Error(`invalid author definition ${goText(item)}: ${err.message}`); }
  });
  if (authors.length > 0) a.authors = authors;
  const schemas = listField(raw, keyLines, 'schemas', '[]map[string]interface {}', errors, schemaOf);
  if (schemas.length > 0) a.schemas = schemas;
  for (const key of ['compile', 'custom', 'labels']) mapField(raw, keyLines, key, a, errors);
  return { annotation: a, errors };
}
