// L095-annotations: decoding a METADATA block's YAML into an annotation, as OPA v1.23.0's
// metadataParser.Parse does (v1/ast/parser.go): yaml.Unmarshal into the raw annotation struct (known
// fields typed, unknown fields ignored, a YAML 1.1 boolean spelling a string outside a bool field),
// then related_resources, compile, schemas, authors, custom and labels validated in that order.
// Every failure is a YamlError, which the stage reports as OPA's rego_parse_error.

import { parseQuery } from '../../parser/parser.js';
import { YamlError } from './yaml.js';
import { fail, isMap, isScalar, isSeq } from './scan.js';

const isNull = (node) => isScalar(node) && node.tag === 'null';

// A string field's value: null is the zero value, a weak boolean its spelling, !!binary its decoded
// text; any other scalar or a collection is the decoder's type error.
function stringField(node, what) {
  if (isNull(node)) return '';
  if (isScalar(node) && (node.tag === 'str' || node.tag === 'binary' || node.weak)) return node.value;
  fail(`cannot unmarshal !!${node.t === 'scalar' ? node.tag : node.t} into string (${what})`);
}

function boolField(node, what) {
  if (isNull(node)) return false;
  if (isScalar(node) && node.tag === 'bool') return node.value;
  fail(`cannot unmarshal !!${node.t === 'scalar' ? node.tag : node.t} into bool (${what})`);
}

function seqField(node, what) {
  if (isNull(node)) return [];
  if (isSeq(node)) return node.items;
  fail(`cannot unmarshal !!${node.t === 'scalar' ? node.tag : node.t} into [] (${what})`);
}

// A map[string]any field's entries as [string, node] pairs: keys must decode as strings.
function stringMap(node, what) {
  if (isNull(node)) return null;
  if (!isMap(node)) fail(`cannot unmarshal !!${node.t === 'scalar' ? node.tag : node.t} into map (${what})`);
  return node.entries.map(([key, value]) => [stringField(key, what), value]);
}

// An untyped YAML value as plain data for custom, labels and schema definitions: maps become Maps
// keyed by their scalar keys (a weak boolean by its spelling), integers BigInts, and a nested
// mapping key that is not a string is convertYAMLMapKeyTypes' error, with its path.
function anyValue(node, path) {
  if (isSeq(node)) return node.items.map((item, i) => anyValue(item, [...path, String(i)]));
  if (isMap(node)) {
    const out = new Map();
    for (const [key, value] of node.entries) {
      const name = mapKeyName(key);
      if (name === null) fail(`invalid map key type(s): ${path.join('/')}`);
      out.set(name, anyValue(value, [...path, name]));
    }
    return out;
  }
  if (node.tag === 'null') return null;
  if (node.weak) return node.text;
  return node.value;
}

function mapKeyName(key) {
  if (!isScalar(key)) return null;
  if (key.weak) return key.text;
  return key.tag === 'str' || key.tag === 'binary' ? key.value : null;
}

// custom and labels: a map[string]any whose nested mapping keys must all be strings.
function customField(node, what) {
  const entries = stringMap(node, what);
  if (entries === null) return null;
  const out = new Map();
  for (const [key, value] of entries) out.set(key, anyValue(value, [key]));
  return out;
}

// Whether `text` parses as one Rego term, and that term; OPA's ParseRef and ParseTerm.
function regoTerm(text) {
  try {
    const body = parseQuery(text);
    if (body.length !== 1 || body[0].kind !== 'Expr' || body[0].negated || (body[0].with ?? []).length > 0) return null;
    return body[0].term;
  } catch {
    return null;
  }
}

const isRefTerm = (term) => term !== null && (term.kind === 'Ref' || term.kind === 'Var');

function relatedResource(node) {
  const bad = (message) => fail(`invalid related-resource definition: ${message}`);
  if (isScalar(node) && (node.tag === 'str' || node.weak)) {
    if (node.value === '') bad('ref URL may not be empty string');
    checkURL(node.value, bad);
    return { ref: node.value, description: '' };
  }
  if (isMap(node)) {
    const fields = new Map(node.entries.map(([k, v]) => [mapKeyName(k), v]));
    const ref = safeString(fields.get('ref')).trim();
    if (ref === '') bad("'ref' value required in object");
    checkURL(ref, bad);
    return { ref, description: safeString(fields.get('description')).trim() };
  }
  bad('invalid value type, must be string or map');
}

// Go's url.Parse refusals that a related resource can meet: control characters, a bad percent
// escape, and an authority with an invalid host or port.
function checkURL(text, bad) {
  if (/[\x00-\x20\x7f]/.test(text.replace(/ /g, '')) || /%(?![0-9a-fA-F]{2})/.test(text)) {
    bad(`parse ${JSON.stringify(text)}: invalid URL escape or control character`);
  }
  const authority = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/(?:[^/?#@]*@)?([^/?#]*)/.exec(text);
  if (authority !== null && !/^(\[[0-9a-fA-F:.]+\]|[A-Za-z0-9._~!$&'()*+,;=-]*)(:[0-9]*)?$/.test(authority[1])) {
    bad(`parse ${JSON.stringify(text)}: invalid character in host name`);
  }
  if (text.startsWith('://')) bad(`parse ${JSON.stringify(text)}: missing protocol scheme`);
}

const safeString = (node) =>
  node !== undefined && isScalar(node) && (node.tag === 'str' || node.weak) ? node.value : '';

function author(node) {
  const bad = (message) => fail(`invalid author definition: ${message}`);
  if (isScalar(node) && (node.tag === 'str' || node.weak)) {
    const parts = node.value.split(/\s+/).filter((part) => part !== '');
    if (parts.length === 0) bad('author is an empty string');
    let email = '';
    const last = parts[parts.length - 1];
    if (last.length >= 2 && last.startsWith('<') && last.endsWith('>')) {
      email = last.slice(1, -1);
      parts.pop();
    }
    return { name: parts.join(' '), email };
  }
  if (isMap(node)) {
    const fields = new Map(node.entries.map(([k, v]) => [mapKeyName(k), v]));
    const name = safeString(fields.get('name')).trim();
    const email = safeString(fields.get('email')).trim();
    if (name === '' && email === '') bad("'name' and/or 'email' values required in object");
    return { name, email };
  }
  bad('invalid value type, must be string or map');
}

function schemaEntry(node) {
  const entries = stringMap(node, 'schemas');
  if (entries === null || entries.length === 0) fail('invalid document reference');
  // OPA unwraps one pair of the map; a second pair's choice is Go map order, which no case can pin.
  const [path, value] = entries[0];
  if (!isRefTerm(regoTerm(path))) fail('invalid document reference');
  if (isScalar(value) && (value.tag === 'str' || value.weak)) {
    const term = regoTerm(value.value);
    const rooted = term !== null && ((term.kind === 'Var' && term.name === 'schema') ||
      (term.kind === 'Ref' && term.head.kind === 'Var' && term.head.name === 'schema'));
    if (!rooted) fail('invalid schema reference');
    return { path, schema: value.value, definition: null };
  }
  if (isMap(value)) {
    try {
      return { path, schema: null, definition: anyValue(value, []) };
    } catch (err) {
      fail(`invalid schema definition: ${err.message}`);
    }
  }
  fail(`invalid schema declaration for path ${JSON.stringify(path)}`);
}

function compileField(node) {
  const entries = stringMap(node, 'compile');
  if (entries === null) return null;
  const fields = new Map(entries);
  const out = { unknowns: [], maskRule: null };
  const unknowns = fields.get('unknowns');
  if (unknowns !== undefined && isSeq(unknowns)) {
    for (const item of unknowns.items) {
      if (!isScalar(item) || (item.tag !== 'str' && !item.weak)) continue;
      if (!isRefTerm(regoTerm(item.value))) fail(`invalid unknowns element ${JSON.stringify(item.value)}`);
      out.unknowns.push(item.value);
    }
  }
  const mask = fields.get('mask_rule');
  if (mask !== undefined && isScalar(mask) && (mask.tag === 'str' || mask.weak)) {
    const term = regoTerm(mask.value);
    if (term === null) fail(`invalid mask_rule annotation ${JSON.stringify(mask.value)}`);
    if (!(term.kind === 'Var' || term.kind === 'Ref' || (term.kind === 'Scalar' && typeof term.value === 'string'))) {
      fail(`invalid mask_rule annotation type ${JSON.stringify(mask.value)}`);
    }
    out.maskRule = mask.value;
  }
  return out;
}

const STRING_FIELDS = ['scope', 'title', 'description'];

/**
 * decodeAnnotation(node): the annotation a METADATA block's YAML node decodes to, with the scope as
 * written ('' when absent or null). A YamlError on any refusal OPA's parser makes.
 */
export function decodeAnnotation(node) {
  const out = {
    scope: '', title: '', entrypoint: false, description: '', organizations: [],
    relatedResources: [], authors: [], schemas: [], compile: null, custom: null, labels: null,
  };
  if (isNull(node)) return out;
  if (!isMap(node)) fail(`cannot unmarshal !!${node.t === 'scalar' ? node.tag : node.t} into annotation`);
  const fields = new Map();
  for (const [key, value] of node.entries) fields.set(stringField(key, 'annotation'), value);
  for (const name of STRING_FIELDS) {
    if (fields.has(name)) out[name] = stringField(fields.get(name), name);
  }
  if (fields.has('entrypoint')) out.entrypoint = boolField(fields.get('entrypoint'), 'entrypoint');
  if (fields.has('organizations')) {
    out.organizations = seqField(fields.get('organizations'), 'organizations')
      .map((item) => stringField(item, 'organizations'));
  }
  const related = fields.has('related_resources') ? seqField(fields.get('related_resources'), 'related_resources') : [];
  const authors = fields.has('authors') ? seqField(fields.get('authors'), 'authors') : [];
  const schemas = fields.has('schemas') ? seqField(fields.get('schemas'), 'schemas') : [];
  out.relatedResources = related.map(relatedResource);
  if (fields.has('compile')) out.compile = compileField(fields.get('compile'));
  out.schemas = schemas.map(schemaEntry);
  out.authors = authors.map(author);
  if (fields.has('custom')) out.custom = customField(fields.get('custom'), 'custom');
  if (fields.has('labels')) out.labels = customField(fields.get('labels'), 'labels');
  return out;
}

export { YamlError };
