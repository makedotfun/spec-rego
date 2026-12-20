// L072-uri: uri.parse, uri.is_valid (Go's net/url). Its row is in DESIGN.md "Leaves".
//
// uri.parse is OPA's reading of Go's url.Parse: an object of the non-empty components among scheme,
// hostname, port, path, raw_path, raw_query and fragment. The opaque part and the userinfo are parsed and
// checked but not reported (mailto:user@example.com reports only its scheme), path and fragment are the
// decoded forms, raw_query is as written, and raw_path is Go's RawPath when Go keeps one and the decoded
// path otherwise, so /path%2Fwith keeps its escape while /a%21b reports /a!b. uri.is_valid is whether the
// text parses and carries a scheme, so the empty string and a relative reference are not valid URIs.
//
// Go's order of checks is kept, because it decides which error a doubly-bad text gets: the fragment is cut
// first and checked last (its error quotes the whole text, every other error quotes the text without the
// fragment), a control character before the fragment is refused before anything else, the query and an
// opaque part are never unescaped or checked, and in an authority the host is checked before the userinfo.
// The helpers in uri/ hold the byte-level escaping and the authority rules.

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { objectOf } from '../core/value.js';
import { bytesToString, escapeBytes, goQuote, unescapeToBytes } from './uri/bytes.js';
import { parseAuthority, splitHostPort } from './uri/host.js';

function getScheme(raw) {
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    const alpha = (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z');
    const rest = (ch >= '0' && ch <= '9') || ch === '+' || ch === '-' || ch === '.';
    if (alpha) continue;
    if (rest && i > 0) continue;
    if (ch === ':' && i > 0) return [raw.slice(0, i).toLowerCase(), raw.slice(i + 1)];
    if (ch === ':') throw new Error('missing protocol scheme');
    return ['', raw];
  }
  return ['', raw];
}

function splitQuery(rest) {
  if (rest.endsWith('?') && rest.indexOf('?') === rest.length - 1) return [rest.slice(0, -1), ''];
  const at = rest.indexOf('?');
  return at < 0 ? [rest, ''] : [rest.slice(0, at), rest.slice(at + 1)];
}

function checkFirstSegment(rest) {
  const segment = rest.split('/')[0];
  if (segment.includes(':')) throw new Error('first path segment in URL cannot contain colon');
}

/** The authority and remaining path of `rest`, or null when `rest` carries no authority. */
function splitAuthority(scheme, rest) {
  const wanted = (scheme !== '' || !rest.startsWith('///')) && rest.startsWith('//');
  if (!wanted) return null;
  const authority = rest.slice(2);
  const slash = authority.indexOf('/');
  return slash < 0 ? [authority, ''] : [authority.slice(0, slash), authority.slice(slash)];
}

/** Go's parse of the text before the fragment: the components it finds, or a thrown Error in Go's words. */
function parseMain(raw) {
  for (const ch of raw) {
    const cp = ch.codePointAt(0);
    if (cp < 0x20 || cp === 0x7f) throw new Error('net/url: invalid control character in URL');
  }
  if (raw === '*') return { scheme: '', host: '', path: '*', rawPath: '*', rawQuery: '' };
  const [scheme, afterScheme] = getScheme(raw);
  const [rest0, rawQuery] = splitQuery(afterScheme);
  let rest = rest0;
  let host = '';
  if (!rest.startsWith('/')) {
    if (scheme !== '') return { scheme, host, path: '', rawPath: '', rawQuery };
    checkFirstSegment(rest);
  }
  const authority = splitAuthority(scheme, rest);
  if (authority !== null) {
    host = parseAuthority(scheme, authority[0]);
    rest = authority[1];
  }
  const pathBytes = unescapeToBytes(rest, 'path');
  const path = bytesToString(pathBytes);
  const rawPath = escapeBytes(pathBytes, 'path') === rest ? path : rest;
  return { scheme, host, path, rawPath, rawQuery };
}

/** The components of `raw`, or a thrown Error carrying Go's whole `parse "...": ...` message. */
function parseURI(raw) {
  const hash = raw.indexOf('#');
  const main = hash < 0 ? raw : raw.slice(0, hash);
  const frag = hash < 0 ? '' : raw.slice(hash + 1);
  let parts;
  try {
    parts = parseMain(main);
  } catch (err) {
    throw new Error(`parse ${goQuote(main)}: ${err.message}`);
  }
  let fragment = '';
  if (frag !== '') {
    try {
      fragment = bytesToString(unescapeToBytes(frag, 'fragment'));
    } catch (err) {
      throw new Error(`parse ${goQuote(raw)}: ${err.message}`);
    }
  }
  const [hostname, port] = splitHostPort(parts.host);
  return {
    scheme: parts.scheme,
    hostname,
    port,
    path: parts.path,
    raw_path: parts.rawPath,
    raw_query: parts.rawQuery,
    fragment,
  };
}

function uriParse(args) {
  const raw = operandOf('uri.parse', 1, args[0], 'string');
  let components;
  try {
    components = parseURI(raw);
  } catch (err) {
    throw builtinError('uri.parse', err.message);
  }
  const pairs = Object.entries(components).filter(([, value]) => value !== '');
  return objectOf(pairs);
}

function uriIsValid(args) {
  const raw = operandOf('uri.is_valid', 1, args[0], 'string');
  try {
    return parseURI(raw).scheme !== '';
  } catch {
    return false;
  }
}

defineBuiltin('uri.parse', { fn: uriParse });
defineBuiltin('uri.is_valid', { fn: uriIsValid });
