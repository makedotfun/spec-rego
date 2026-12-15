// L095-annotations: OPA's own checks of a decoded annotation's fields, after yaml.Unmarshal (v1/ast/parser.go,
// metadataParser.Parse): related resources and their URLs, the compile annotation's unknowns and mask rule, schema
// references and definitions, authors, and the custom and labels maps, whose maps must have string keys all through.

import { parseQuery } from '../../parser/parser.js';
import { YamlError } from './yaml-reader.js';
import { urlError } from './url.js';

/** A field OPA refuses after decoding; its message is OPA's, a parse error's, never compared. */
export class AnnotationError extends YamlError {
  constructor(message) {
    super(message);
    this.message = message;
  }
}

const fail = (message) => {
  throw new AnnotationError(message);
};

const SPACE = '\\t\\n\\v\\f\\r \\u0085\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000';
const EDGES = new RegExp(`^[${SPACE}]+|[${SPACE}]+$`, 'g');
const FIELDS = new RegExp(`[${SPACE}]+`);

/** Go's strings.TrimSpace. */
export const trimSpace = (s) => s.replace(EDGES, '');

/** Go's convertYAMLMapKeyTypes: a decoded value whose maps all have string keys, else the refusal. */
function convert(value) {
  if (Array.isArray(value)) {
    value.forEach(convert);
  } else if (value !== null && typeof value === 'object' && value.map !== undefined) {
    if (value.map !== 'string') fail('invalid map key type(s)');
    value.entries.forEach(([, v]) => convert(v));
  }
  return value;
}

const isStringMap = (value) => value !== null && typeof value === 'object' && value.map === 'string';
const entryOf = (map, key) => map.entries.find(([k]) => k === key)?.[1];
const safeString = (map, key) => (typeof entryOf(map, key) === 'string' ? entryOf(map, key) : '');

/** The one term of `text` as OPA's ParseTerm reads it, or null when it is no single term. */
function parseTerm(text) {
  let body;
  try {
    body = parseQuery(text);
  } catch {
    return null;
  }
  if (body.length !== 1) return null;
  const [literal] = body;
  if (literal.kind !== 'Expr' || literal.negated || literal.with.length > 0) return null;
  return literal.term.kind === 'Call' ? null : literal.term;
}

const isRef = (text) => parseTerm(text)?.kind === 'Ref';

function relatedResource(value) {
  convert(value);
  if (typeof value === 'string') {
    if (value.length === 0) fail('ref URL may not be empty string');
    if (urlError(value) !== null) fail(urlError(value));
  } else if (isStringMap(value)) {
    const ref = trimSpace(safeString(value, 'ref'));
    if (ref.length === 0) fail('\'ref\' value required in object');
    if (urlError(ref) !== null) fail(urlError(ref));
  } else {
    fail('invalid value type, must be string or map');
  }
}

function author(value) {
  convert(value);
  if (typeof value === 'string') {
    if (trimSpace(value).split(FIELDS).filter((s) => s !== '').length === 0) fail('author is an empty string');
  } else if (isStringMap(value)) {
    if (trimSpace(safeString(value, 'name')) === '' && trimSpace(safeString(value, 'email')) === '') {
      fail('\'name\' and/or \'email\' values required in object');
    }
  } else {
    fail('invalid value type, must be string or map');
  }
}

function compileAnnotation(entries) {
  const unknowns = entries.find(([k]) => k === 'unknowns')?.[1];
  if (Array.isArray(unknowns)) {
    for (const unknown of unknowns) {
      if (typeof unknown === 'string' && !isRef(unknown)) fail(`invalid unknowns element "${unknown}"`);
    }
  }
  const mask = entries.find(([k]) => k === 'mask_rule')?.[1];
  if (typeof mask === 'string') {
    const term = parseTerm(mask);
    if (term === null) fail(`invalid mask_rule annotation "${mask}"`);
    const ok = term.kind === 'Var' || term.kind === 'Ref' || (term.kind === 'Scalar' && typeof term.value === 'string');
    if (!ok) fail(`invalid mask_rule annotation type "${mask}"`);
  }
}

const isSchemaRef = (term) => (term?.kind === 'Var' && term.name === 'schema')
  || (term?.kind === 'Ref' && term.head.kind === 'Var' && term.head.name === 'schema');

function schema(pairs) {
  const [key, value] = pairs?.[0] ?? ['', undefined];
  if (!isRef(key)) fail('invalid document reference');
  if (typeof value === 'string') {
    if (!isSchemaRef(parseTerm(value))) fail('invalid schema reference');
  } else if (isStringMap(value)) {
    convert(value);
  } else {
    fail(`invalid schema declaration for path "${key}"`);
  }
}

/** OPA's checks of a decoded annotation `raw`, in OPA's order; throws an AnnotationError. */
export function checkFields(raw) {
  raw.relatedResources.forEach(relatedResource);
  if (raw.compile !== null) compileAnnotation(raw.compile);
  raw.schemas.forEach(schema);
  raw.authors.forEach(author);
  for (const map of [raw.custom, raw.labels]) (map ?? []).forEach(([, v]) => convert(v));
}
