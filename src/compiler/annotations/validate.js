// L095-annotations: a parsed METADATA mapping checked as OPA checks its rawAnnotation, and normalized to the shape
// L096-metadata will read: authors as {name, email}, related resources as {ref, description}, schemas as
// {path, schema} pairs with their refs already split into segments. A field of the wrong shape throws YamlError,
// which the stage reports as OPA's rego_parse_error. Unknown fields are ignored, as Go's yaml ignores them.

import { YamlError } from './yaml-flow.js';

const fail = (message) => {
  throw new YamlError(message);
};

const isMap = (v) => v instanceof Map;

// A YAML scalar as a Go string field reads it: a number or boolean in its written form, null as empty.
function asString(value, field) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return fail(`cannot unmarshal ${Array.isArray(value) ? 'sequence' : 'mapping'} into string for ${field}`);
}

function asBool(value, field) {
  if (value === null || value === undefined) return false;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string' && /^(y|yes|n|no|on|off)$/i.test(value)) return /^(y|yes|on)$/i.test(value);
  return fail(`cannot unmarshal into bool for ${field}`);
}

function asList(value, field) {
  if (value === null || value === undefined) return undefined;
  if (!Array.isArray(value)) fail(`cannot unmarshal into sequence for ${field}`);
  return value;
}

// A YAML mapping as a plain object, for custom and labels: string keys only at the top, as map[string]any has it.
function asObject(value, field) {
  if (value === null || value === undefined) return undefined;
  if (!isMap(value)) fail(`cannot unmarshal into mapping for ${field}`);
  const out = {};
  for (const [k, v] of value) {
    if (typeof k !== 'string') fail(`cannot unmarshal key into string for ${field}`);
    out[k] = plain(v);
  }
  return out;
}

function plain(value) {
  if (Array.isArray(value)) return value.map(plain);
  if (isMap(value)) {
    const out = {};
    for (const [k, v] of value) out[String(k)] = plain(v);
    return out;
  }
  return value;
}

// An author string: "Name <email>", "<email>", or a bare name.
function authorOf(item) {
  if (typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean') {
    const text = asString(item, 'authors').trim();
    const m = /^(.*?)\s*<([^<>]*)>$/.exec(text);
    if (m === null) {
      if (text === '') fail('author must have a name or an email');
      return { name: text };
    }
    const out = {};
    if (m[1].trim() !== '') out.name = m[1].trim();
    if (m[2].trim() !== '') out.email = m[2].trim();
    if (out.name === undefined && out.email === undefined) fail('author must have a name or an email');
    return out;
  }
  if (!isMap(item)) fail('cannot unmarshal into author');
  const out = {};
  const name = asString(item.get('name'), 'authors.name');
  const email = asString(item.get('email'), 'authors.email');
  if (name !== '') out.name = name;
  if (email !== '') out.email = email;
  if (out.name === undefined && out.email === undefined) fail('author must have a name or an email');
  return out;
}

// A related resource: a URL string, or a mapping with a required ref and an optional description.
function resourceOf(item) {
  if (!isMap(item)) {
    const ref = asString(item, 'related_resources');
    checkUrl(ref);
    return { ref };
  }
  const ref = asString(item.get('ref'), 'related_resources.ref');
  if (ref === '') fail('related resource must have a ref');
  checkUrl(ref);
  const out = { ref };
  const description = asString(item.get('description'), 'related_resources.description');
  if (description !== '') out.description = description;
  return out;
}

// Go's url.Parse, as far as an annotation feels it: no spaces or controls, a scheme of letters, digits, +, - and .
// before any colon, and every % followed by two hex digits.
function checkUrl(ref) {
  if (/[\s\x00-\x1f\x7f]/.test(ref)) fail(`invalid related resource URL '${ref}'`);
  if (/%(?![0-9a-fA-F]{2})/.test(ref)) fail(`invalid related resource URL '${ref}'`);
  const colon = ref.indexOf(':');
  if (colon > 0 && !/^[a-zA-Z][a-zA-Z0-9+.-]*$/.test(ref.slice(0, colon)) && !ref.slice(0, colon).includes('/')) {
    fail(`invalid related resource URL '${ref}'`);
  }
}

// A Rego ref as written in a schemas entry, split into segments, or null when it is not one: a head name, then
// .name, ["string"] and [number] segments.
export function refSegments(text) {
  const head = /^[A-Za-z_][A-Za-z0-9_]*/.exec(text);
  if (head === null) return null;
  const segments = [head[0]];
  let rest = text.slice(head[0].length);
  while (rest !== '') {
    let m = /^\.([A-Za-z_][A-Za-z0-9_]*)/.exec(rest);
    if (m !== null) {
      segments.push(m[1]);
      rest = rest.slice(m[0].length);
      continue;
    }
    m = /^\[\s*"((?:[^"\\]|\\.)*)"\s*\]/.exec(rest);
    if (m !== null) {
      try {
        segments.push(JSON.parse(`"${m[1]}"`));
      } catch {
        return null;
      }
      rest = rest.slice(m[0].length);
      continue;
    }
    m = /^\[\s*(-?[0-9]+)\s*\]/.exec(rest);
    if (m !== null) {
      segments.push(Number(m[1]));
      rest = rest.slice(m[0].length);
      continue;
    }
    return null;
  }
  return segments;
}

// One schemas entry: a mapping of value paths (input or data refs) to a schema ref or an inline schema.
function schemasOf(value) {
  const list = asList(value, 'schemas');
  if (list === undefined) return undefined;
  const out = [];
  for (const item of list) {
    if (!isMap(item)) fail('cannot unmarshal into schema annotation');
    for (const [k, v] of item) {
      const pathText = asString(k, 'schemas');
      const path = refSegments(pathText);
      if (path === null || (path[0] !== 'input' && path[0] !== 'data')) {
        fail(`invalid schema annotation path '${pathText}': paths must start with input or data`);
      }
      out.push({ path, pathText, schema: schemaValue(v) });
    }
  }
  return out;
}

function schemaValue(value) {
  if (isMap(value)) return plain(value);
  if (typeof value === 'boolean') return value;
  const text = asString(value, 'schemas');
  const segments = refSegments(text);
  if (segments === null || segments[0] !== 'schema') fail(`invalid schema annotation '${text}'`);
  return { ref: text, segments };
}

const STRING_FIELDS = ['scope', 'title', 'description', 'id'];

/** The annotation a METADATA mapping declares, normalized; throws YamlError on a field of the wrong shape. */
export function annotationOf(doc) {
  if (doc === null) doc = new Map();
  if (!isMap(doc)) fail('cannot unmarshal METADATA block into annotation');
  const out = { scope: '', entrypoint: false };
  for (const field of STRING_FIELDS) {
    if (doc.has(field)) out[field] = asString(doc.get(field), field);
  }
  if (doc.has('entrypoint')) out.entrypoint = asBool(doc.get('entrypoint'), 'entrypoint');
  const authors = asList(doc.get('authors'), 'authors');
  if (authors !== undefined) out.authors = authors.map(authorOf);
  const organizations = asList(doc.get('organizations'), 'organizations');
  if (organizations !== undefined) out.organizations = organizations.map((o) => asString(o, 'organizations'));
  const resources = asList(doc.get('related_resources'), 'related_resources');
  if (resources !== undefined) out.relatedResources = resources.map(resourceOf);
  const schemas = schemasOf(doc.get('schemas'));
  if (schemas !== undefined) out.schemas = schemas;
  const custom = asObject(doc.get('custom'), 'custom');
  if (custom !== undefined) out.custom = custom;
  const labels = asObject(doc.get('labels'), 'labels');
  if (labels !== undefined) out.labels = labels;
  return out;
}
