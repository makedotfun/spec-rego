// L095-annotations: the METADATA blocks among a module's comments and the annotation each declares, as OPA's
// ast/parser.go reads them (metadataBlocks, metadataParser.Parse): the block's YAML decoded into the raw fields,
// then each related resource, schema and author checked with OPA's messages. A faulty block throws AnnotationError.

import { quote } from '../../core/text.js';
import { parseYaml, YamlError } from './yaml.js';
import {
  asBool, asSeq, asString, asStringMap, checkKeys, fail, resolve, safeString, show, toRego,
} from './values.js';

/** Whether the comment `c` ({text, line, col}, text from its '#') opens a METADATA block (IsMetadataComment). */
export const isMetadataComment = (c) => c.col === 1 && c.text.slice(1).trim().startsWith('METADATA');

/** The METADATA blocks among `comments`: each an array of comments, the METADATA comment first. */
export function metadataBlocks(comments) {
  const blocks = [];
  let i = 0;
  while (i < comments.length) {
    if (!isMetadataComment(comments[i])) {
      i += 1;
      continue;
    }
    let end = i + 1;
    while (end < comments.length && comments[end].col === 1 && comments[end].line === comments[end - 1].line + 1
      && !isMetadataComment(comments[end])) end += 1;
    blocks.push(comments.slice(i, end));
    i = end;
  }
  return blocks;
}

const FIELDS = {
  scope: (n, raw) => { raw.scope = asString(n); },
  title: (n, raw) => { raw.title = asString(n); },
  entrypoint: (n, raw) => { raw.entrypoint = asBool(n); },
  description: (n, raw) => { raw.description = asString(n); },
  organizations: (n, raw) => { raw.organizations = asSeq(n, asString, '[]string'); },
  related_resources: (n, raw) => { raw.relatedResources = asSeq(n, resolve, '[]interface {}'); },
  authors: (n, raw) => { raw.authors = asSeq(n, resolve, '[]interface {}'); },
  schemas: (n, raw) => { raw.schemas = asSeq(n, (item) => asStringMap(item, resolve, 'map[string]interface {}'), '[]map[string]interface {}'); },
  compile: (n, raw) => { raw.compile = asStringMap(n, resolve, 'map[string]interface {}'); },
  custom: (n, raw) => { raw.custom = asStringMap(n, resolve, 'map[string]interface {}'); },
  labels: (n, raw) => { raw.labels = asStringMap(n, resolve, 'map[string]interface {}'); },
};

// The rawAnnotation of the block's YAML tree.
function decodeRaw(root) {
  const raw = {
    scope: '', title: '', entrypoint: false, description: '', organizations: null, relatedResources: null,
    authors: null, schemas: null, compile: null, custom: null, labels: null,
  };
  if (root === null) return raw;
  if (root.kind !== 'map') fail(`cannot unmarshal !!${root.kind === 'seq' ? 'seq' : 'str'} into ast.rawAnnotation`);
  for (const [key, value] of root.entries) {
    const field = FIELDS[asString(key)];
    if (field !== undefined) field(value, raw);
  }
  return raw;
}

const IDENT = '[a-zA-Z_][a-zA-Z0-9_]*';
const REF = new RegExp(`^${IDENT}(\\.${IDENT}|\\[("(?:[^"\\\\]|\\\\.)*"|[0-9]+|${IDENT})\\])*$`);

/** The segments of the Rego ref `text` as ast.Ref.toArray writes them, or null when it is no ref. */
export function refSegments(text) {
  if (!REF.test(text)) return null;
  const out = [];
  const re = /\.([a-zA-Z_][a-zA-Z0-9_]*)|\[("(?:[^"\\]|\\.)*"|[^\]]+)\]|^[a-zA-Z_][a-zA-Z0-9_]*/g;
  for (const m of text.matchAll(re)) {
    if (m[1] !== undefined) out.push(m[1]);
    else if (m[2] !== undefined) out.push(m[2].startsWith('"') ? JSON.parse(m[2]) : m[2]);
    else out.push(m[0]);
  }
  return out;
}

function parseAuthor(v) {
  const a = checkKeys(v);
  if (typeof a === 'string') {
    const parts = a.split(/\s+/).filter((p) => p !== '');
    if (parts.length === 0) fail('author is an empty string');
    const trailing = parts[parts.length - 1];
    let email = '';
    if (trailing.length >= 2 && trailing.startsWith('<') && trailing.endsWith('>')) {
      email = trailing.slice(1, -1);
      parts.pop();
    }
    return { name: parts.join(' '), email };
  }
  if (a instanceof Map) {
    const name = safeString(a, 'name').trim();
    const email = safeString(a, 'email').trim();
    if (name.length > 0 || email.length > 0) return { name, email };
    fail("'name' and/or 'email' values required in object");
  }
  return fail('invalid value type, must be string or map');
}

// url.Parse's refusals that a METADATA block can meet.
function checkUrl(s) {
  if (/[\x00-\x1f\x7f]/.test(s)) fail(`parse ${quote(s)}: net/url: invalid control character in URL`);
  const bad = /%(?![0-9a-fA-F]{2})/.exec(s);
  if (bad !== null) fail(`parse ${quote(s)}: invalid URL escape ${quote(s.slice(bad.index, bad.index + 3))}`);
  return s;
}

function parseRelatedResource(v) {
  const rr = checkKeys(v);
  if (typeof rr === 'string') {
    if (rr.length > 0) return { ref: checkUrl(rr), description: '' };
    fail('ref URL may not be empty string');
  }
  if (rr instanceof Map) {
    const description = safeString(rr, 'description').trim();
    const ref = safeString(rr, 'ref').trim();
    if (ref.length > 0) return { ref: checkUrl(ref), description };
    fail("'ref' value required in object");
  }
  return fail('invalid value type, must be string or map');
}

function parseSchema(pair) {
  const [k, v] = pair.size > 0 ? [...pair][0] : ['', null];
  const path = refSegments(k);
  if (path === null) fail('invalid document reference');
  if (typeof v === 'string') {
    const schema = refSegments(v);
    if (schema === null || schema[0] !== 'schema') fail('invalid schema reference');
    return { path, schema, definition: null };
  }
  if (v instanceof Map) {
    try {
      return { path, schema: null, definition: toRego(checkKeys(v)) };
    } catch (e) {
      if (e.name === 'AnnotationError') fail(`invalid schema definition: ${e.message}`);
      throw e;
    }
  }
  return fail(`invalid schema declaration for path ${quote(k)}`);
}

function checkCompile(compile) {
  const unknowns = compile.get('unknowns');
  if (Array.isArray(unknowns)) {
    for (const u of unknowns) if (typeof u === 'string' && refSegments(u) === null) fail(`invalid unknowns element ${quote(u)}: invalid ref`);
  }
  const mask = compile.get('mask_rule');
  if (typeof mask === 'string' && refSegments(mask) === null && !/^"(?:[^"\\]|\\.)*"$/.test(mask)) {
    fail(`invalid mask_rule annotation ${quote(mask)}: invalid term`);
  }
}

// A custom or labels map: each value's mapping keys checked, the path starting below the value's own key.
function checkValues(m) {
  for (const v of m.values()) checkKeys(v);
  return m;
}

function wrapped(prefix, run) {
  try {
    return run();
  } catch (e) {
    if (e.name === 'AnnotationError') fail(`${prefix}${e.message}`);
    throw e;
  }
}

/**
 * The annotation of the METADATA `block` (its comments, {text, line, col}): {line, scope, title, entrypoint,
 * description, organizations, relatedResources, authors, schemas, custom, labels, node}, `node` to be attached.
 */
export function parseMetadataBlock(block) {
  const body = block.slice(1).map((c) => `${c.text.slice(1).replace(/^ /, '')}\n`).join('');
  if (body.trim() === '') fail('expected METADATA block, found whitespace');
  let root;
  try {
    root = parseYaml(body);
  } catch (e) {
    // Any refusal of the YAML is OPA's parse error; the reader's own slip on an odd block is reported as one too.
    fail(e instanceof YamlError ? e.message : `yaml: ${e.message}`);
  }
  const raw = decodeRaw(root);
  const a = {
    line: block[0].line,
    scope: raw.scope,
    title: raw.title,
    entrypoint: raw.entrypoint,
    description: raw.description,
    organizations: raw.organizations ?? [],
    relatedResources: [],
    authors: [],
    schemas: [],
    custom: null,
    labels: null,
    node: null,
  };
  for (const v of raw.relatedResources ?? []) {
    a.relatedResources.push(wrapped(`invalid related-resource definition ${show(v)}: `, () => parseRelatedResource(v)));
  }
  if (raw.compile !== null) checkCompile(raw.compile);
  for (const pair of raw.schemas ?? []) a.schemas.push(parseSchema(pair));
  for (const v of raw.authors ?? []) a.authors.push(wrapped(`invalid author definition ${show(v)}: `, () => parseAuthor(v)));
  if (raw.custom !== null) a.custom = toRego(checkValues(raw.custom));
  if (raw.labels !== null) a.labels = toRego(checkValues(raw.labels));
  return a;
}
