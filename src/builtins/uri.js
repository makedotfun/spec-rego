// L072-uri: uri.parse, uri.is_valid (Go's net/url). Its row is in DESIGN.md "Leaves".
//
// Both are Go's url.Parse as OPA v1.23.0 calls it. uri.parse answers an object of the non-empty components only:
// scheme (lowercased), hostname and port (URL.Hostname and URL.Port, so brackets and a valid port are stripped
// from the host), path with raw_path beside it, raw_query and fragment. The opaque part, the userinfo and
// ForceQuery never appear, so mailto:user@example.com is {"scheme": "mailto"} and a trailing '?' alone leaves no
// trace. raw_path is URL.RawPath when Parse set it and the path itself when it did not: RawPath is set exactly
// when the default escaping of the decoded path differs from the path as written, so /a%21b has path /a!b and
// raw_path /a!b, while /path%2Fwith has raw_path /path%2Fwith. uri.is_valid is false for the empty string and
// otherwise whether Parse succeeds, so a bare space and a control character in the fragment are valid and a
// control character before the '#' is not.
//
// The parse is Go's, step for step, on byte strings (uri/bytes.js): the fragment is cut at the first '#' before
// anything else and an error before it quotes the URL without the fragment, an error in it quotes the whole;
// the scheme, the query split, opaque rootless paths, the first-segment colon rule, the authority with its
// userinfo and host checks (an IP-literal host goes through netip.ParseAddr, uri/netip.js), and setPath's
// RawPath rule. A failure is eval_builtin_error `uri.parse: parse "<url>": <Go's error>`, the URL Go-quoted.

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { objectOf } from '../core/value.js';
import { ParseFailure, bytesOf, escapePath, quoteBytes, stringOf, unescape } from './uri/bytes.js';
import { parseAddrIs4 } from './uri/netip.js';

/** Go's getScheme: [scheme, rest], the scheme '' when there is none; a leading ':' is its one error. */
function getScheme(raw) {
  for (let i = 0; i < raw.length; i += 1) {
    const c = raw[i];
    if (/[a-zA-Z]/.test(c)) continue;
    if (/[0-9+.-]/.test(c)) {
      if (i === 0) return ['', raw];
      continue;
    }
    if (c === ':') {
      if (i === 0) throw new ParseFailure('missing protocol scheme');
      return [raw.slice(0, i), raw.slice(i + 1)];
    }
    return ['', raw];
  }
  return ['', raw];
}

/** Go's validOptionalPort: '' or ':' and ASCII digits, the digits possibly none. */
const validOptionalPort = (port) => port === '' || /^:[0-9]*$/.test(port);

/** The colonPort checked as parseHost checks it, its error quoting the port part as written. */
function checkPort(colonPort) {
  if (!validOptionalPort(colonPort)) throw new ParseFailure(`invalid port ${quoteBytes(colonPort)} after host`);
}

/** An IP-literal host, brackets and all: port first, then the hostname unescaped, then netip.ParseAddr. */
function parseBracketHost(host) {
  const close = host.lastIndexOf(']');
  if (close < 0) throw new ParseFailure("missing ']' in host");
  const colonPort = host.slice(close + 1);
  checkPort(colonPort);
  const hostname = host.slice(1, close);
  const zoneAt = hostname.indexOf('%25');
  const unescaped = zoneAt >= 0
    ? unescape(hostname.slice(0, zoneAt), 'host') + unescape(hostname.slice(zoneAt), 'zone')
    : unescape(hostname, 'host');
  if (parseAddrIs4(unescaped)) throw new ParseFailure('invalid IP-literal');
  return `[${unescaped}]${unescape(colonPort, 'host')}`;
}

/** Go's parseHost: the host as URL.Host holds it, unescaped, or its error. */
function parseHost(scheme, host) {
  const open = host.lastIndexOf('[');
  if (open > 0) throw new ParseFailure('invalid IP-literal');
  if (open === 0) return parseBracketHost(host);
  let colon = host.indexOf(':');
  if (colon !== -1) {
    // Colons in the host are refused for http and https only: there the first colon starts the port, for any
    // other scheme (or none) the last one does, so postgres://a:1,b:2 keeps a:1,b as its hostname.
    if (scheme !== 'http' && scheme !== 'https') colon = host.lastIndexOf(':');
    checkPort(host.slice(colon));
  }
  return unescape(host, 'host');
}

const USERINFO_OK = /^[a-zA-Z0-9\-._:~!$&'()*+,;=%@]*$/;

/** Go's parseAuthority: the host, the userinfo checked and unescaped for its errors and then dropped. */
function parseAuthority(scheme, authority) {
  const at = authority.lastIndexOf('@');
  const host = parseHost(scheme, at < 0 ? authority : authority.slice(at + 1));
  if (at < 0) return host;
  const userinfo = authority.slice(0, at);
  if (!USERINFO_OK.test(userinfo)) throw new ParseFailure('net/url: invalid userinfo');
  const colon = userinfo.indexOf(':');
  if (colon < 0) unescape(userinfo, 'user');
  else {
    unescape(userinfo.slice(0, colon), 'user');
    unescape(userinfo.slice(colon + 1), 'user');
  }
  return host;
}

/** The query split of parse(): [rest, rawQuery], a lone trailing '?' being ForceQuery and leaving no query. */
function splitQuery(rest) {
  if (rest.endsWith('?') && rest.split('?').length === 2) return [rest.slice(0, -1), ''];
  const at = rest.indexOf('?');
  return at < 0 ? [rest, ''] : [rest.slice(0, at), rest.slice(at + 1)];
}

const emptyUrl = () => ({ scheme: '', host: '', path: '', rawPath: '', rawQuery: '', fragment: '' });

/** Go's parse(raw, false) over the part before any '#': the URL's fields as byte strings, or a ParseFailure. */
function parseNoFragment(raw) {
  for (const c of raw) {
    const code = c.charCodeAt(0);
    if (code < 0x20 || code === 0x7f) throw new ParseFailure('net/url: invalid control character in URL');
  }
  const url = emptyUrl();
  if (raw === '*') {
    url.path = '*';
    return url;
  }
  const [scheme, afterScheme] = getScheme(raw);
  url.scheme = scheme.toLowerCase();
  const [rest, rawQuery] = splitQuery(afterScheme);
  url.rawQuery = rawQuery;
  if (!rest.startsWith('/')) {
    if (url.scheme !== '') return url; // opaque: dropped, with the query and fragment still kept
    if (rest.split('/')[0].includes(':')) {
      throw new ParseFailure('first path segment in URL cannot contain colon');
    }
  }
  let path = rest;
  if ((url.scheme !== '' || !rest.startsWith('///')) && rest.startsWith('//')) {
    const authority = rest.slice(2);
    const slash = authority.indexOf('/');
    url.host = parseAuthority(url.scheme, slash < 0 ? authority : authority.slice(0, slash));
    path = slash < 0 ? '' : authority.slice(slash);
  }
  url.path = unescape(path, 'path');
  url.rawPath = escapePath(url.path) === path ? '' : path;
  return url;
}

/** Go's url.Parse over byte string `raw`, a failure carrying the whole `parse "<url>": ...` message. */
function parseUrl(raw) {
  const hash = raw.indexOf('#');
  const before = hash < 0 ? raw : raw.slice(0, hash);
  const fragment = hash < 0 ? '' : raw.slice(hash + 1);
  let url;
  try {
    url = parseNoFragment(before);
  } catch (err) {
    if (!(err instanceof ParseFailure)) throw err;
    throw new ParseFailure(`parse ${quoteBytes(before)}: ${err.message}`);
  }
  if (fragment === '') return url;
  try {
    url.fragment = unescape(fragment, 'fragment');
  } catch (err) {
    if (!(err instanceof ParseFailure)) throw err;
    throw new ParseFailure(`parse ${quoteBytes(raw)}: ${err.message}`);
  }
  return url;
}

/** Go's splitHostPort, behind URL.Hostname and URL.Port: a valid port and one pair of brackets stripped. */
function splitHostPort(hostPort) {
  let host = hostPort;
  let port = '';
  const colon = host.lastIndexOf(':');
  if (colon !== -1 && validOptionalPort(host.slice(colon))) {
    port = host.slice(colon + 1);
    host = host.slice(0, colon);
  }
  if (host.startsWith('[') && host.endsWith(']')) host = host.slice(1, -1);
  return [host, port];
}

/** The object uri.parse answers: every non-empty component, decoded from its byte string. */
function components(url) {
  const [hostname, port] = splitHostPort(url.host);
  const fields = [
    ['scheme', url.scheme],
    ['hostname', hostname],
    ['port', port],
    ['path', url.path],
    ['raw_path', url.path === '' ? '' : url.rawPath === '' ? url.path : url.rawPath],
    ['raw_query', url.rawQuery],
    ['fragment', url.fragment],
  ];
  return objectOf(fields.filter(([, value]) => value !== '').map(([key, value]) => [key, stringOf(value)]));
}

defineBuiltin('uri.parse', {
  fn: (args) => {
    const input = operandOf('uri.parse', 1, args[0], 'string');
    try {
      return components(parseUrl(bytesOf(input)));
    } catch (err) {
      if (!(err instanceof ParseFailure)) throw err;
      throw builtinError('uri.parse', err.message);
    }
  },
});

defineBuiltin('uri.is_valid', {
  fn: (args) => {
    const input = operandOf('uri.is_valid', 1, args[0], 'string');
    if (input === '') return false;
    try {
      parseUrl(bytesOf(input));
      return true;
    } catch (err) {
      if (!(err instanceof ParseFailure)) throw err;
      return false;
    }
  },
});
