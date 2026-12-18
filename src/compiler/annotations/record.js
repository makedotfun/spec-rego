// A METADATA block's YAML read into OPA's Annotations (v1/ast/parser.go `metadataParser.Parse`): the fields it keeps
// and each refusal it makes. `readAnnotations(text)` returns the record, or null when OPA's parser refuses the block
// (a rego_parse_error whose message is never compared). A record is {scope, title, entrypoint, description,
// organizations, relatedResources, authors, schemas, custom, labels}; `custom` and `labels` hold generic YAML values.
// Adapted from OPA v1.23.0 (Apache-2.0, Copyright The OPA Authors).

import { decodeRaw } from './yaml-decode.js';
import { parseYaml } from './yaml-parse.js';
import { fail, YamlError } from './yaml-reader.js';
import { parseRefText, parseTermText, pathError, segmentValues } from './refs.js';
import { parseUrl } from './url.js';

// Go's unicode.IsSpace, for strings.TrimSpace and strings.Fields.
const SPACE = '[\\t-\\r \\u0085\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000]';
const TRIM = new RegExp(`^${SPACE}+|${SPACE}+$`, 'g');
export const trimSpace = (s) => s.replace(TRIM, '');
const fields = (s) => trimSpace(s).split(new RegExp(`${SPACE}+`)).filter((x) => x !== '');

// What OPA's parser refuses in a block fails like a YAML error does.
const refuse = () => fail('refused');

// convertYAMLMapKeyTypes: a general map's keys must be strings, down through general maps and arrays.
function convert(x) {
  if (Array.isArray(x)) return x.map(convert);
  if (x !== null && typeof x === 'object' && 'anymap' in x) {
    return { strmap: x.anymap.map(([k, v]) => (typeof k === 'string' ? [k, convert(v)] : refuse())) };
  }
  return x;
}

const mapGet = (m, key) => m.strmap.findLast(([k]) => k === key)?.[1];
const safeString = (m, key) => {
  const v = mapGet(m, key);
  return typeof v === 'string' ? trimSpace(v) : '';
};
const isStrMap = (x) => x !== null && typeof x === 'object' && 'strmap' in x;

function relatedResource(raw) {
  const rr = convert(raw);
  if (typeof rr === 'string') {
    const ref = parseUrl(rr);
    if (rr === '' || ref === null) refuse();
    return { ref, description: '' };
  }
  if (!isStrMap(rr)) return refuse();
  const description = safeString(rr, 'description');
  const text = safeString(rr, 'ref');
  const ref = text === '' ? null : parseUrl(text);
  return ref === null ? refuse() : { ref, description };
}

function authorOfString(s) {
  const parts = fields(s);
  if (parts.length === 0) refuse();
  const last = parts[parts.length - 1];
  const email = last.length >= 2 && last.startsWith('<') && last.endsWith('>');
  return { name: parts.slice(0, email ? -1 : undefined).join(' '), email: email ? last.slice(1, -1) : '' };
}

function author(raw) {
  const a = convert(raw);
  if (typeof a === 'string') return authorOfString(a);
  if (!isStrMap(a)) return refuse();
  const name = safeString(a, 'name');
  const email = safeString(a, 'email');
  return name === '' && email === '' ? refuse() : { name, email };
}

function compile(c) {
  const unknowns = mapGet(c, 'unknowns');
  if (Array.isArray(unknowns)) for (const u of unknowns) if (typeof u === 'string' && parseRefText(u) === null) refuse();
  const mask = mapGet(c, 'mask_rule');
  if (typeof mask === 'string') {
    const term = parseTermText(mask);
    if (term === null || !(term.kind === 'Var' || term.kind === 'Ref' || (term.kind === 'Scalar' && typeof term.value === 'string'))) refuse();
  }
}

// The path and the schema of a `schemas` entry: a ref array for each, and the definition if it has one.
function schema(pair) {
  const [first] = pair === null ? [] : pair.strmap;
  const [key, value] = first ?? ['', null];
  const path = parseRefText(key);
  if (path === null) refuse();
  const record = { path: segmentValues(path), error: pathError(path.slice(1)) };
  if (typeof value === 'string') {
    const term = parseTermText(value);
    const segments = term?.kind === 'Var' ? [term.name] : parseRefText(value);
    if (segments === null || segments[0] !== 'schema') refuse();
    record.schema = segmentValues(segments);
  } else if (isStrMap(value)) record.definition = value;
  else refuse();
  return record;
}

const mapValues = (m) => (m === null || m === undefined ? undefined : { strmap: m.strmap.map(([k, v]) => [k, convert(v)]) });

/** The Annotations of the YAML `text`, or null for a block OPA's parser refuses. */
export function readAnnotations(text) {
  try {
    const raw = decodeRaw(parseYaml(text));
    const record = {
      scope: raw.scope ?? '',
      title: raw.title ?? '',
      entrypoint: raw.entrypoint ?? false,
      description: raw.description ?? '',
      organizations: raw.organizations ?? [],
      relatedResources: (raw.related_resources ?? []).map(relatedResource),
      authors: (raw.authors ?? []).map(author),
      schemas: (raw.schemas ?? []).map(schema),
      custom: mapValues(raw.custom),
      labels: mapValues(raw.labels),
    };
    if (raw.compile !== undefined && raw.compile !== null) compile(raw.compile);
    return record;
  } catch (error) {
    if (error instanceof YamlError) return null;
    throw error;
  }
}
