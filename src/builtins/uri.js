// L072-uri: OPA v1.23.0's projection of Go's net/url.Parse.
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { objectOf } from '../core/value.js';
import { parseAuthority } from './uri/authority.js';
import { asBytes, asString, ParseError, quoteBytes, unescapeBytes } from './uri/bytes.js';

function parseReference(reference) {
  if (/[\x00-\x1f\x7f]/.test(reference)) {
    throw new ParseError('net/url: invalid control character in URL');
  }
  if (reference.startsWith(':')) throw new ParseError('missing protocol scheme');
  const prefix = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.exec(reference)?.[0] ?? '';
  const scheme = prefix.slice(0, -1).toLowerCase();
  const rest = reference.slice(prefix.length);
  const queryAt = rest.indexOf('?');
  const fields = {
    scheme,
    raw_query: queryAt < 0 ? '' : asString(rest.slice(queryAt + 1)),
  };
  const location = queryAt < 0 ? rest : rest.slice(0, queryAt);
  if (scheme && !location.startsWith('/')) return fields;
  if (location.split('/', 1)[0].includes(':')) {
    throw new ParseError('first path segment in URL cannot contain colon');
  }
  if (location.startsWith('//') && (scheme || !location.startsWith('///'))) {
    const authority = location.slice(2).split('/', 1)[0];
    Object.assign(fields, parseAuthority(authority, scheme));
    addPath(fields, location.slice(2 + authority.length));
  } else {
    addPath(fields, location);
  }
  return fields;
}

function addPath(fields, raw) {
  if (!raw) return;
  const path = unescapeBytes(raw);
  const canonical = path.replace(/[^a-zA-Z0-9_.~$/&+,;=:@-]/g,
    (byte) => '%' + byte.charCodeAt(0).toString(16).padStart(2, '0').toUpperCase());
  fields.path = asString(path);
  fields.raw_path = raw === canonical ? fields.path : asString(raw);
}

function parseURI(raw) {
  const bytes = asBytes(raw);
  const hash = bytes.indexOf('#');
  const reference = hash < 0 ? bytes : bytes.slice(0, hash);
  let errorInput = reference;
  try {
    const fields = parseReference(reference);
    if (hash >= 0) {
      errorInput = bytes;
      fields.fragment = asString(unescapeBytes(bytes.slice(hash + 1)));
    }
    return fields;
  } catch (error) {
    if (!(error instanceof ParseError)) throw error;
    throw new ParseError('parse ' + quoteBytes(errorInput) + ': ' + error.message);
  }
}

function uriParse([value]) {
  const name = 'uri.parse';
  const raw = operandOf(name, 1, value, 'string');
  try {
    return objectOf(Object.entries(parseURI(raw)).filter(([, field]) => field !== ''));
  } catch (error) {
    if (!(error instanceof ParseError)) throw error;
    throw builtinError(name, error.message);
  }
}

function uriIsValid([raw]) {
  if (typeof raw !== 'string' || raw === '') return false;
  try {
    parseURI(raw);
    return true;
  } catch (error) {
    if (!(error instanceof ParseError)) throw error;
    return false;
  }
}

defineBuiltin('uri.parse', { fn: uriParse });
defineBuiltin('uri.is_valid', { fn: uriIsValid });
