// L095-annotations: a METADATA block's YAML (yaml.js) read into an annotation, as OPA's metadataParser.Parse does:
// the known fields with yaml.v3's coercions into the rawAnnotation struct (a number or boolean into a string field
// takes its own spelling, null leaves the zero value, a sequence or mapping there is an error), authors and related
// resources in their string and mapping forms, schemas with their document references, the compile annotation
// validated, and custom/labels with their nested mapping keys checked. Unknown fields are ignored. Every refusal is
// a YamlError, reported as OPA's parse error. The annotation is a plain object; L096-metadata turns it into a value.

import { YamlError, YamlNumber, scalarText } from './scalar.js';

const fail = (why) => { throw new YamlError(why); };
const isMap = (v) => v instanceof Map;

function stringField(v) {
  if (v === undefined || v === null) return '';
  const text = scalarText(v);
  if (text === null) fail('cannot unmarshal into string');
  return text;
}

function seqField(v) {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) fail('cannot unmarshal into slice');
  return v;
}

function mapField(v) {
  if (v === undefined || v === null) return null;
  if (!isMap(v)) fail('cannot unmarshal into map');
  return v;
}

// A nested YAML value with every mapping key a string (OPA's convertYAMLMapKeyTypes), or an error.
function convertKeys(v) {
  if (isMap(v)) {
    const out = new Map();
    for (const [key, value] of v) {
      if (typeof key !== 'string') fail('invalid map key type(s)');
      out.set(key, convertKeys(value));
    }
    return out;
  }
  if (Array.isArray(v)) return v.map(convertKeys);
  return v;
}

// custom/labels: the top mapping's keys coerce to strings as yaml.v3 fills map[string]any; nested keys must be
// strings already.
function customField(v) {
  const map = mapField(v);
  if (map === null) return null;
  const out = new Map();
  for (const [key, value] of map) {
    const name = scalarText(key);
    if (name === null) fail('invalid map key type(s)');
    out.set(name, convertKeys(value));
  }
  return out.size > 0 ? out : null;
}

const safeString = (map, key) => (typeof map.get(key) === 'string' ? map.get(key).trim() : '');

function parseAuthor(v) {
  const value = convertKeys(v);
  if (typeof value === 'string') {
    const parts = value.split(/\s+/).filter((p) => p !== '');
    if (parts.length === 0) fail('author is an empty string');
    const last = parts[parts.length - 1];
    if (last.length >= 2 && last.startsWith('<') && last.endsWith('>')) {
      return { name: parts.slice(0, -1).join(' '), email: last.slice(1, -1) };
    }
    return { name: parts.join(' '), email: '' };
  }
  if (isMap(value)) {
    const name = safeString(value, 'name');
    const email = safeString(value, 'email');
    if (name === '' && email === '') fail("'name' and/or 'email' values required in object");
    return { name, email };
  }
  return fail('invalid author definition');
}

function checkUrl(text) {
  // Go's url.Parse refuses control characters, a bad percent escape, and a colon in the first path segment of a
  // relative reference.
  if (/[\u0000-\u0020\u007f]/.test(text) || /%(?![0-9a-fA-F]{2})/.test(text)) fail('invalid URL');
  const colon = text.indexOf(':');
  const slash = text.indexOf('/');
  if (colon > 0 && (slash === -1 || colon < slash) && !/^[a-zA-Z][a-zA-Z0-9+.-]*$/.test(text.slice(0, colon))) {
    fail('invalid URL');
  }
  return text;
}

function parseRelated(v) {
  const value = convertKeys(v);
  if (typeof value === 'string') {
    if (value === '') fail('ref URL may not be empty string');
    return { ref: checkUrl(value), description: '' };
  }
  if (isMap(value)) {
    const ref = safeString(value, 'ref');
    if (ref === '') fail("'ref' value required in object");
    return { ref: checkUrl(ref), description: safeString(value, 'description') };
  }
  return fail('invalid related-resource definition');
}

// A document reference as OPA's ParseRef reads it (input.x[0], data.a["b c"]), as its path of strings: the head
// name, then each segment's text. A bare name or anything else is no document reference.
export function refPath(text) {
  const m = /^([a-zA-Z_][a-zA-Z0-9_]*)((?:\.[a-zA-Z_][a-zA-Z0-9_]*|\[(?:"(?:[^"\\]|\\.)*"|-?[0-9]+(?:\.[0-9]+)?|true|false|null)\])*)$/.exec(text.trim());
  if (m === null || (m[2] === '' && m[1] !== 'input' && m[1] !== 'data')) return null;
  const path = [m[1]];
  for (const seg of m[2].matchAll(/\.([a-zA-Z_][a-zA-Z0-9_]*)|\[("(?:[^"\\]|\\.)*"|-?[0-9]+(?:\.[0-9]+)?|true|false|null)\]/g)) {
    path.push(seg[1] ?? (seg[2].startsWith('"') ? JSON.parse(seg[2]) : seg[2]));
  }
  return path;
}

function parseSchema(pair) {
  if (!isMap(pair)) fail('cannot unmarshal into map');
  const [key, value] = [...pair.entries()][0] ?? ['', null];
  const path = typeof key === 'string' ? refPath(key) : null;
  if (path === null) fail('invalid document reference');
  if (typeof value === 'string') {
    const schema = value.trim() === 'schema' ? ['schema'] : refPath(value);
    if (schema === null || schema[0] !== 'schema') fail('invalid schema reference');
    return { path, schema, definition: null };
  }
  if (isMap(value)) return { path, schema: null, definition: convertKeys(value) };
  return fail('invalid schema declaration');
}

function checkCompile(v) {
  const map = mapField(v);
  if (map === null) return;
  const unknowns = map.get('unknowns');
  if (Array.isArray(unknowns)) {
    for (const u of unknowns) if (typeof u === 'string' && refPath(u) === null && !/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(u.trim())) fail('invalid unknowns element');
  }
  const mask = map.get('mask_rule');
  if (typeof mask === 'string' && refPath(mask) === null && !/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(mask.trim())
    && !/^"(?:[^"\\]|\\.)*"$/.test(mask.trim())) fail('invalid mask_rule annotation');
}

/** The annotation a METADATA block's YAML value `raw` declares; throws YamlError as OPA's parser refuses it. */
export function annotationOf(raw) {
  if (raw === null) raw = new Map();
  if (!isMap(raw)) fail('cannot unmarshal into annotation');
  const entrypoint = raw.get('entrypoint');
  if (entrypoint !== undefined && entrypoint !== null && typeof entrypoint !== 'boolean') fail('cannot unmarshal into bool');
  const organizations = seqField(raw.get('organizations')).filter((v) => v !== null).map(stringField);
  const annotation = {
    scope: stringField(raw.get('scope')),
    title: stringField(raw.get('title')),
    entrypoint: entrypoint === true,
    description: stringField(raw.get('description')),
    organizations,
    relatedResources: seqField(raw.get('related_resources')).map(parseRelated),
    authors: seqField(raw.get('authors')).map(parseAuthor),
    schemas: seqField(raw.get('schemas')).map(parseSchema),
    custom: customField(raw.get('custom')),
    labels: customField(raw.get('labels')),
    node: null,
    module: -1,
    line: 0,
    path: null,
  };
  checkCompile(raw.get('compile'));
  return annotation;
}

export { YamlNumber };
