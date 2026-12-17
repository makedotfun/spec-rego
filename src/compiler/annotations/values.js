// L095-annotations: raw METADATA YAML values into annotation objects and Rego values, as
// OPA's metadataParser.Parse, parseAuthor, parseRelatedResource and Annotations.toTerm do.

import { num } from '../../core/number.js';
import { arrayOf, objectOf } from '../../core/value.js';
import { YamlNum, yamlError } from './yaml-scalar.js';

export function toRegoValue(value) {
  if (value instanceof YamlNum) return num(value.text);
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) return arrayOf(value.map(toRegoValue));
  if (value instanceof Map) {
    const pairs = [];
    for (const [k, v] of value) {
      if (typeof k !== 'string') throw yamlError('invalid map key type');
      pairs.push([k, toRegoValue(v)]);
    }
    return objectOf(pairs);
  }
  throw yamlError('unsupported yaml value');
}

function requireString(value, field) {
  if (value === null || value === undefined) return '';
  if (typeof value !== 'string') throw yamlError(`cannot unmarshal value into ${field}`);
  return value;
}

function parseAuthorString(text) {
  const parts = text.trim().split(/\s+/u).filter((p) => p !== '');
  if (parts.length === 0) throw yamlError('author is an empty string');
  let email = '';
  let count = parts.length;
  const last = parts[parts.length - 1];
  if (last.length >= 2 && last.startsWith('<') && last.endsWith('>')) {
    email = last.slice(1, -1);
    count -= 1;
  }
  return { name: parts.slice(0, count).join(' '), email };
}

function parseAuthor(item) {
  if (typeof item === 'string') return parseAuthorString(item);
  if (!(item instanceof Map)) throw yamlError('invalid author definition');
  const name = item.get('name');
  const email = item.get('email');
  const n = typeof name === 'string' ? name.trim() : '';
  const e = typeof email === 'string' ? email.trim() : '';
  if (n === '' && e === '') throw yamlError("'name' and/or 'email' values required in object");
  return { name: n, email: e };
}

function parseRelatedResource(item) {
  if (typeof item === 'string') {
    if (item === '') throw yamlError('ref URL may not be empty string');
    return { ref: item, description: '' };
  }
  if (!(item instanceof Map)) throw yamlError('invalid related resource');
  const refRaw = item.get('ref');
  const descRaw = item.get('description');
  const ref = typeof refRaw === 'string' ? refRaw.trim() : '';
  const description = typeof descRaw === 'string' ? descRaw.trim() : '';
  if (ref === '') throw yamlError("'ref' value required in object");
  return { ref, description };
}

const SEG = '[A-Za-z_][A-Za-z0-9_]*';
const PATH_RE = new RegExp(`^${SEG}(?:\\.${SEG})*$`);
const SCHEMA_RE = new RegExp(`^(?:schema)(?:\\.${SEG})*$`);

export function parseRefPath(text, schemaOnly) {
  if (typeof text !== 'string' || !PATH_RE.test(text)) throw yamlError('invalid reference');
  const parts = text.split('.');
  if (schemaOnly) {
    if (!SCHEMA_RE.test(text)) throw yamlError('invalid schema reference');
  }
  return parts;
}

function parseSchemas(list) {
  if (list === null || list === undefined) return [];
  if (!Array.isArray(list)) throw yamlError('cannot unmarshal schemas');
  const out = [];
  for (const item of list) {
    if (!(item instanceof Map) || item.size === 0) throw yamlError('cannot unmarshal schema entry');
    const [pathText, value] = item.entries().next().value;
    const path = parseRefPath(pathText, false);
    if (typeof value === 'string') out.push({ path, schema: parseRefPath(value, true) });
    else if (value instanceof Map) out.push({ path, definition: toRegoValue(value) });
    else throw yamlError('invalid schema declaration');
  }
  return out;
}

function parseCompile(map) {
  if (map === null || map === undefined) return null;
  if (!(map instanceof Map)) throw yamlError('invalid compile annotation');
  const unknowns = map.get('unknowns');
  if (Array.isArray(unknowns)) {
    for (const u of unknowns) if (typeof u === 'string') parseRefPath(u, false);
  }
  const mask = map.get('mask_rule');
  if (typeof mask === 'string') {
    if (!PATH_RE.test(mask)) throw yamlError('invalid mask_rule annotation');
  }
  return { unknowns, maskRule: typeof mask === 'string' ? mask : null };
}

function parseLabels(map, field) {
  if (map === null || map === undefined) return null;
  if (!(map instanceof Map)) throw yamlError(`invalid ${field} annotation`);
  return toRegoValue(map);
}

/** annotationFromMap(raw, meta): the annotation object from a parsed YAML root Map. */
export function annotationFromMap(raw, meta) {
  const get = (key) => raw.get(key);
  const ann = {
    scope: requireString(get('scope'), 'scope'),
    title: requireString(get('title'), 'title'),
    entrypoint: false,
    description: requireString(get('description'), 'description'),
    organizations: [],
    relatedResources: [],
    authors: [],
    schemas: [],
    compile: null,
    custom: null,
    labels: null,
    row: meta.row,
    endRow: meta.endRow,
    moduleIndex: meta.moduleIndex,
    node: null,
    targetPath: null,
  };
  const entry = get('entrypoint');
  if (entry !== null && entry !== undefined) {
    if (typeof entry !== 'boolean') throw yamlError('cannot unmarshal entrypoint');
    ann.entrypoint = entry;
  }
  const orgs = get('organizations');
  if (orgs !== null && orgs !== undefined) {
    if (!Array.isArray(orgs) || orgs.some((o) => typeof o !== 'string')) throw yamlError('cannot unmarshal organizations');
    ann.organizations = orgs;
  }
  const rel = get('related_resources');
  if (rel !== null && rel !== undefined) {
    if (!Array.isArray(rel)) throw yamlError('cannot unmarshal related_resources');
    ann.relatedResources = rel.map(parseRelatedResource);
  }
  const authors = get('authors');
  if (authors !== null && authors !== undefined) {
    if (!Array.isArray(authors)) throw yamlError('cannot unmarshal authors');
    ann.authors = authors.map(parseAuthor);
  }
  ann.schemas = parseSchemas(get('schemas'));
  ann.compile = parseCompile(get('compile'));
  ann.custom = parseLabels(get('custom'), 'custom');
  ann.labels = parseLabels(get('labels'), 'labels');
  return ann;
}

/** annotationTerm(ann): the Rego object rego.metadata returns for the annotation. */
export function annotationTerm(ann) {
  const entries = [];
  if (ann.scope !== '') entries.push(['scope', ann.scope]);
  if (ann.title !== '') entries.push(['title', ann.title]);
  if (ann.entrypoint) entries.push(['entrypoint', true]);
  if (ann.description !== '') entries.push(['description', ann.description]);
  if (ann.organizations.length > 0) entries.push(['organizations', arrayOf(ann.organizations)]);
  if (ann.relatedResources.length > 0) {
    entries.push(['related_resources', arrayOf(ann.relatedResources.map((r) => objectOf([
      ...(r.ref !== '' ? [['ref', r.ref]] : []),
      ...(r.description !== '' ? [['description', r.description]] : []),
    ])))]);
  }
  if (ann.authors.length > 0) {
    entries.push(['authors', arrayOf(ann.authors.map((a) => objectOf([
      ...(a.name !== '' ? [['name', a.name]] : []),
      ...(a.email !== '' ? [['email', a.email]] : []),
    ])))]);
  }
  if (ann.schemas.length > 0) {
    entries.push(['schemas', arrayOf(ann.schemas.map((s) => objectOf([
      ['path', arrayOf(s.path)],
      ...(s.schema !== undefined ? [['schema', arrayOf(s.schema)]] : []),
      ...(s.definition !== undefined ? [['definition', s.definition]] : []),
    ])))]);
  }
  if (ann.custom !== null && ann.custom.size > 0) entries.push(['custom', ann.custom]);
  if (ann.labels !== null && ann.labels.size > 0) entries.push(['labels', ann.labels]);
  return objectOf(entries);
}
