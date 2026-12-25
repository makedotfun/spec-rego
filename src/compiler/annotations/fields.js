// L095-annotations: the structured fields of a METADATA block, as OPA's parser reads them from the decoded
// YAML (parser.go parseAuthor, parseRelatedResource, the schemas and compile handling): authors and
// related resources in string or object form, schema associations, compile unknowns and mask rule, and
// custom/labels data turned into Rego values. Every refusal is a YamlError, reported as rego_parse_error.

import { num } from '../../core/number.js';
import { arrayOf, objectOf } from '../../core/value.js';
import { parseQuery } from '../../parser/parser.js';
import { convertMapKeys } from './decode.js';
import { YamlError } from './yaml-util.js';

// Go's strconv.FormatFloat(f, 'g', -1, 64), the text a YAML float takes as a Rego number: shortest digits,
// scientific outside exponents -4..5. Null for a non-finite float, which has no Rego number text.
export function goFloatText(value) {
  if (!Number.isFinite(value)) return null;
  if (value === 0) return Object.is(value, -0) ? '-0' : '0';
  const sign = value < 0 ? '-' : '';
  const [mantissa, exponent] = Math.abs(value).toExponential().split('e');
  const digits = mantissa.replace('.', '');
  const exp = Number(exponent);
  if (exp < -4 || exp >= 6) {
    const rest = digits.length > 1 ? `.${digits.slice(1)}` : '';
    return `${sign}${digits[0]}${rest}e${exp < 0 ? '-' : '+'}${String(Math.abs(exp)).padStart(2, '0')}`;
  }
  const point = exp + 1;
  if (point <= 0) return `${sign}0.${'0'.repeat(-point)}${digits}`;
  if (point >= digits.length) return `${sign}${digits}${'0'.repeat(point - digits.length)}`;
  return `${sign}${digits.slice(0, point)}.${digits.slice(point)}`;
}

/** A decoded YAML `any` as a Rego value: custom, labels and schema definitions. */
export function toRegoValue(value) {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return value;
  if (typeof value === 'bigint') return num(value);
  if (typeof value === 'number') {
    const text = goFloatText(value);
    return text === null ? value : num(text);
  }
  if (Array.isArray(value)) return arrayOf(value.map(toRegoValue));
  if (value instanceof Map) return objectOf([...value].map(([k, v]) => [k, toRegoValue(v)]));
  if (typeof value === 'object' && 'timestamp' in value) return value.timestamp;
  throw new YamlError('invalid map key type(s): ');
}

const safeString = (map, key) => {
  const value = map.get(key);
  return typeof value === 'string' ? value.trim() : '';
};

// An author entry: "Name <email>", "Name", "<email>", or {name, email} with at least one present.
function parseAuthor(entry) {
  const value = convertMapKeys(entry);
  if (typeof value === 'string') {
    const parts = value.split(/\s+/).filter((part) => part !== '');
    if (parts.length === 0) throw new YamlError('invalid author definition : author is an empty string');
    let email = '';
    const trailing = parts[parts.length - 1];
    if (trailing.length >= 2 && trailing.startsWith('<') && trailing.endsWith('>')) {
      email = trailing.slice(1, -1);
      parts.pop();
    }
    return { name: parts.join(' '), email };
  }
  if (value instanceof Map) {
    const name = safeString(value, 'name');
    const email = safeString(value, 'email');
    if (name !== '' || email !== '') return { name, email };
    throw new YamlError("invalid author definition: 'name' and/or 'email' values required in object");
  }
  throw new YamlError('invalid author definition: invalid value type, must be string or map');
}

function utf8Bytes(text) {
  const bytes = [];
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if (cp < 0x80) bytes.push(cp);
    else if (cp < 0x800) bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    else bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
  }
  return bytes;
}

// Percent-encode the characters of `text` Go's url.URL.String escapes in a path or fragment, keeping
// existing escapes and the reserved characters of that part.
function escapeUrlPart(text, reserved) {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '%' && /^[0-9a-fA-F]{2}$/.test(text.slice(i + 1, i + 3))) {
      out += text.slice(i, i + 3);
      i += 2;
    } else if (/[A-Za-z0-9\-._~]/.test(c) || reserved.includes(c)) out += c;
    else out += utf8Bytes(c).map((b) => `%${b.toString(16).toUpperCase().padStart(2, '0')}`).join('');
  }
  return out;
}

// The authority and remaining path of a URL text after its scheme, query and fragment are off, the host
// checked as Go checks it; authority null when the text has no `//`.
function splitAuthority(text, rest) {
  if (!rest.startsWith('//')) return [null, rest];
  const end = rest.indexOf('/', 2);
  const authority = end === -1 ? rest.slice(2) : rest.slice(2, end);
  const host = authority.slice(authority.lastIndexOf('@') + 1);
  const port = /:([^:]*)$/.exec(host.replace(/^\[[^\]]*\]/, ''));
  if (host.includes(' ') || (port !== null && !/^[0-9]*$/.test(port[1]))) {
    throw new YamlError(`parse ${JSON.stringify(text)}: invalid character in host name`);
  }
  if (host.startsWith('[') && !host.includes(']')) {
    throw new YamlError(`parse ${JSON.stringify(text)}: missing ']' in host`);
  }
  return [authority, end === -1 ? '' : rest.slice(end)];
}

// Go's net/url Parse, the part of it a related resource can reach: the normalized URL text, or a refusal
// for control characters, bad escapes, a colon in the first path segment, or a bad host or port.
export function parseUrl(text) {
  if (/[\x00-\x1f\x7f]/.test(text)) throw new YamlError(`parse ${JSON.stringify(text)}: net/url: invalid control character in URL`);
  const schemeMatch = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(text);
  const scheme = schemeMatch === null ? '' : schemeMatch[1].toLowerCase();
  let rest = scheme === '' ? text : text.slice(schemeMatch[0].length);
  if (scheme === '' && /^[^/?#]*:/.test(rest)) {
    throw new YamlError(`parse ${JSON.stringify(text)}: first path segment in URL cannot contain colon`);
  }
  const hashAt = rest.indexOf('#');
  const fragment = hashAt === -1 ? null : rest.slice(hashAt + 1);
  if (hashAt !== -1) rest = rest.slice(0, hashAt);
  const queryAt = rest.indexOf('?');
  const query = queryAt === -1 ? null : rest.slice(queryAt + 1);
  if (queryAt !== -1) rest = rest.slice(0, queryAt);
  const [authority, pathText] = splitAuthority(text, rest);
  rest = pathText;
  for (const part of [authority ?? '', rest, fragment ?? '']) {
    if (/%(?![0-9a-fA-F]{2})/.test(part)) {
      throw new YamlError(`parse ${JSON.stringify(text)}: invalid URL escape`);
    }
  }
  const opaque = scheme !== '' && authority === null && !rest.startsWith('/');
  const path = opaque ? rest : escapeUrlPart(rest, "!$&'()*+,;=:@/");
  return `${scheme === '' ? '' : `${scheme}:`}${authority === null ? '' : `//${authority}`}${path}`
    + `${query === null ? '' : `?${query}`}${fragment === null ? '' : `#${escapeUrlPart(fragment, "!$&'()*+,;=:@/?")}`}`;
}

// A related-resource entry: a URL string, or {ref, description} with ref required.
function parseRelatedResource(entry) {
  const value = convertMapKeys(entry);
  if (typeof value === 'string') {
    if (value === '') throw new YamlError('invalid related-resource definition : ref URL may not be empty string');
    return { ref: parseUrl(value), description: '' };
  }
  if (value instanceof Map) {
    const ref = safeString(value, 'ref');
    if (ref === '') throw new YamlError("invalid related-resource definition: 'ref' value required in object");
    return { ref: parseUrl(ref), description: safeString(value, 'description') };
  }
  throw new YamlError('invalid related-resource definition: invalid value type, must be string or map');
}

// The segments of a ref text as strings (a string segment as itself, any other as its text), or null when
// the text is no ref: a bare variable other than data/input, or unparseable.
function refSegments(text) {
  let body;
  try {
    body = parseQuery(text);
  } catch {
    return null;
  }
  if (body.length !== 1 || body[0].kind !== 'Expr' || body[0].term.kind !== 'Ref') return null;
  const term = body[0].term;
  return [term.head.name, ...term.path.map((seg) => (seg.kind === 'Scalar' && typeof seg.value === 'string'
    ? seg.value
    : seg.text.replace(/^"|"$/g, '')))];
}

function parseSchema(pair) {
  const [path, value] = pair === null || pair.size === 0 ? ['', null] : [...pair][0];
  const pathSegments = refSegments(path);
  if (pathSegments === null) throw new YamlError('invalid document reference');
  if (typeof value === 'string') {
    const schema = value === 'schema' ? ['schema'] : refSegments(value);
    if (schema === null || schema[0] !== 'schema') throw new YamlError('invalid schema reference');
    return { path: pathSegments, schema, definition: null };
  }
  if (value instanceof Map) {
    let definition;
    try {
      definition = toRegoValue(convertMapKeys(value));
    } catch (error) {
      throw new YamlError(`invalid schema definition: ${error.message}`);
    }
    return { path: pathSegments, schema: null, definition };
  }
  throw new YamlError(`invalid schema declaration for path ${JSON.stringify(path)}`);
}

function parseCompile(compile) {
  if (compile === null) return null;
  const unknowns = [];
  const rawUnknowns = compile.get('unknowns');
  if (Array.isArray(rawUnknowns)) {
    for (const each of rawUnknowns) {
      if (typeof each !== 'string') continue;
      const segments = refSegments(each);
      if (segments === null) throw new YamlError(`invalid unknowns element ${JSON.stringify(each)}: expected ref`);
      unknowns.push(segments);
    }
  }
  let maskRule = null;
  const mask = compile.get('mask_rule');
  if (typeof mask === 'string') {
    maskRule = refSegments(mask) ?? (/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(mask) ? [mask] : null);
    if (maskRule === null) {
      let term = null;
      try {
        term = parseQuery(mask)[0]?.term ?? null;
      } catch {
        term = null;
      }
      if (term === null || term.kind !== 'Scalar' || typeof term.value !== 'string') {
        throw new YamlError(`invalid mask_rule annotation ${JSON.stringify(mask)}`);
      }
      maskRule = [term.value];
    }
  }
  return { unknowns, maskRule };
}

const convertedMap = (map) => (map === null
  ? null
  : objectOf([...map].map(([key, value]) => [key, toRegoValue(convertMapKeys(value))])));

/**
 * annotationFields(raw): the structured annotation fields of a decoded block: authors, relatedResources,
 * schemas, compile, custom and labels, in the shapes docs/leaves/L095-annotations.md records.
 */
export function annotationFields(raw) {
  // OPA reads the fields in this order, so the first invalid one is the error it reports.
  const relatedResources = (raw.relatedResources ?? []).map(parseRelatedResource);
  const compile = parseCompile(raw.compile);
  const schemas = (raw.schemas ?? []).map(parseSchema);
  const authors = (raw.authors ?? []).map(parseAuthor);
  const custom = convertedMap(raw.custom);
  const labels = convertedMap(raw.labels);
  return { authors, relatedResources, schemas, compile, custom, labels };
}
