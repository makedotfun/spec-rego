// L072-uri: uri.parse, uri.is_valid (Go's net/url). Its row is in DESIGN.md "Leaves".
//
// Both read the string as Go's url.Parse does, byte for byte: the fragment is cut first (so a failure before it
// names the URL without the fragment, and a failure in it names the whole), a scheme is lower-cased, a rootless
// rest after a scheme is opaque and no path, `//` opens an authority (uri/host.js), the path and fragment are
// percent-decoded, and the raw query is kept as written, escapes unchecked. uri.parse answers an object of the
// components that are not empty: scheme, hostname, port, path, raw_path, raw_query, fragment. raw_path is the
// escaped path (Go's EscapedPath) with an escape of a pchar other than `/` written as the character itself, so
// `%2F` stays escaped and `%21` reads `!`. A parse failure is a builtin error carrying Go's own message,
// `parse "<url>": <why>`. uri.is_valid is whether the string parses and has a scheme: a URI, not a reference.

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { quote } from '../core/text.js';
import { objectOf } from '../core/value.js';
import { UriError, fromBytes, toBytes } from './uri/bytes.js';
import { escapeBytes, hexValue, isHex, unescapeBytes, validEncodedPath } from './uri/escape.js';
import { parseAuthority, splitHostPort } from './uri/host.js';

// A scheme at the head of the byte string `s`: [scheme, rest], ['', s] when there is none, or Go's error for a
// colon with nothing before it.
function getScheme(s) {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    const letter = (c >= 0x41 && c <= 0x5a) || (c >= 0x61 && c <= 0x7a);
    if (letter) continue;
    if ((c >= 0x30 && c <= 0x39) || s[i] === '+' || s[i] === '-' || s[i] === '.') {
      if (i === 0) return ['', s];
      continue;
    }
    if (s[i] === ':') {
      if (i === 0) throw new UriError('missing protocol scheme');
      return [s.slice(0, i), s.slice(i + 1)];
    }
    return ['', s];
  }
  return ['', s];
}

// The path of the byte string `rest` set as Go's setPath sets it: decoded, with the written form kept as a hint
// only when it is not the default escaping of the decoded path.
function setPath(url, rest) {
  url.path = unescapeBytes(rest, 'path');
  url.rawPathHint = escapeBytes(url.path, 'path') === rest ? '' : rest;
}

// Go's EscapedPath: the hint when it is a valid escaping of the path, `*` as itself, else the default escaping.
function escapedPath(url) {
  if (url.rawPathHint !== '' && validEncodedPath(url.rawPathHint)) {
    let decoded = null;
    try {
      decoded = unescapeBytes(url.rawPathHint, 'path');
    } catch {
      decoded = null;
    }
    if (decoded === url.path) return url.rawPathHint;
  }
  if (url.path === '*') return '*';
  return escapeBytes(url.path, 'path');
}

const PCHAR = "-._~!$&'()*+,;=:@";

// raw_path: the escaped path with each escape of a pchar but `/` (unreserved, a sub-delim, `:` or `@`) written
// as the character; every other escape stands as written, its hex case kept.
function rawPath(url) {
  const escaped = escapedPath(url);
  let out = '';
  for (let i = 0; i < escaped.length; i++) {
    const c = i + 2 < escaped.length && escaped[i] === '%' && isHex(escaped[i + 1]) && isHex(escaped[i + 2])
      ? (hexValue(escaped[i + 1]) << 4) | hexValue(escaped[i + 2])
      : -1;
    const ch = c >= 0 ? String.fromCharCode(c) : '';
    const alnum = (c >= 0x30 && c <= 0x39) || (c >= 0x41 && c <= 0x5a) || (c >= 0x61 && c <= 0x7a);
    if (c >= 0 && (alnum || PCHAR.includes(ch))) {
      out += ch;
      i += 2;
    } else {
      out += escaped[i];
    }
  }
  return out;
}

// url.Parse of the byte string `s` without its fragment: scheme, opaque or authority and path, raw query.
function parseRest(s) {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x20 || c === 0x7f) throw new UriError('net/url: invalid control character in URL');
  }
  const url = { scheme: '', host: '', path: '', rawPathHint: '', rawQuery: '', fragment: '' };
  if (s === '*') {
    url.path = '*';
    return url;
  }
  const [scheme, afterScheme] = getScheme(s);
  url.scheme = scheme.toLowerCase();
  let rest = afterScheme;
  if (rest.endsWith('?') && rest.indexOf('?') === rest.length - 1) {
    rest = rest.slice(0, -1);
  } else {
    const q = rest.indexOf('?');
    if (q >= 0) {
      url.rawQuery = rest.slice(q + 1);
      rest = rest.slice(0, q);
    }
  }
  if (!rest.startsWith('/')) {
    if (url.scheme !== '') return url;
    const segment = rest.split('/')[0];
    if (segment.includes(':')) throw new UriError('first path segment in URL cannot contain colon');
  }
  if (rest.startsWith('//')) {
    const authority = rest.slice(2);
    const slash = authority.indexOf('/');
    url.host = parseAuthority(url.scheme, slash >= 0 ? authority.slice(0, slash) : authority);
    rest = slash >= 0 ? authority.slice(slash) : '';
  }
  setPath(url, rest);
  return url;
}

// url.Parse of the string `input`, or a UriError whose message is Go's whole `parse "<url>": <why>`.
function parseUri(input) {
  const bytes = toBytes(input);
  const hash = bytes.indexOf('#');
  const head = hash >= 0 ? bytes.slice(0, hash) : bytes;
  const frag = hash >= 0 ? bytes.slice(hash + 1) : '';
  let url;
  try {
    url = parseRest(head);
  } catch (err) {
    if (err instanceof UriError) throw new UriError(`parse ${quote(fromBytes(head))}: ${err.message}`);
    throw err;
  }
  if (frag === '') return url;
  try {
    url.fragment = unescapeBytes(frag, 'fragment');
  } catch (err) {
    if (err instanceof UriError) throw new UriError(`parse ${quote(input)}: ${err.message}`);
    throw err;
  }
  return url;
}

function uriParse(args) {
  const input = operandOf('uri.parse', 1, args[0], 'string');
  let url;
  try {
    url = parseUri(input);
  } catch (err) {
    if (err instanceof UriError) throw builtinError('uri.parse', err.message);
    throw err;
  }
  const { hostname, port } = splitHostPort(url.host);
  const fields = [
    ['scheme', url.scheme],
    ['hostname', hostname],
    ['port', port],
    ['path', url.path],
    ['raw_path', url.path === '' ? '' : rawPath(url)],
    ['raw_query', url.rawQuery],
    ['fragment', url.fragment],
  ];
  return objectOf(fields.filter(([, v]) => v !== '').map(([k, v]) => [k, fromBytes(v)]));
}

function uriIsValid(args) {
  const input = operandOf('uri.is_valid', 1, args[0], 'string');
  try {
    return parseUri(input).scheme !== '';
  } catch (err) {
    if (err instanceof UriError) return false;
    throw err;
  }
}

defineBuiltin('uri.parse', { fn: uriParse });
defineBuiltin('uri.is_valid', { fn: uriIsValid });
