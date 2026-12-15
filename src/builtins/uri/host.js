// L072-uri helpers: Go net/url's authority, parseAuthority and parseHost. The host is checked before the userinfo,
// a bracketed host must hold an IPv6 address (netip.ParseAddr, uri/netip.js), a port is ASCII digits or nothing,
// and a host with several colons is refused unless the scheme is postgres or postgresql, whose comma-separated
// host list Go still permits. Strings are byte strings (uri/bytes.js).

import { UriError, quoteBytes } from './bytes.js';
import { unescapeBytes } from './escape.js';
import { parseAddrKind } from './netip.js';

/** Whether `port` is empty or a colon followed by ASCII digits alone (Go's validOptionalPort). */
export function validOptionalPort(port) {
  if (port === '') return true;
  if (port[0] !== ':') return false;
  for (let i = 1; i < port.length; i++) {
    if (port[i] < '0' || port[i] > '9') return false;
  }
  return true;
}

function invalidPort(colonPort) {
  return new UriError(`invalid port ${quoteBytes(colonPort)} after host`);
}

// A bracketed host `[<hostname>]<colonPort>`: the port checked first, then the hostname unescaped (a %25 opens
// the zone, unescaped by the zone rules), then read as an IP address, which must not be IPv4.
function parseBracketedHost(host) {
  const close = host.lastIndexOf(']');
  if (close < 0) throw new UriError("missing ']' in host");
  const colonPort = host.slice(close + 1);
  if (!validOptionalPort(colonPort)) throw invalidPort(colonPort);
  const port = unescapeBytes(colonPort, 'host');
  const hostname = host.slice(1, close);
  const zoneAt = hostname.indexOf('%25');
  const unescaped = zoneAt >= 0
    ? unescapeBytes(hostname.slice(0, zoneAt), 'host') + unescapeBytes(hostname.slice(zoneAt), 'zone')
    : unescapeBytes(hostname, 'host');
  let kind;
  try {
    kind = parseAddrKind(unescaped);
  } catch (err) {
    throw new UriError(`invalid host: ${err.message}`);
  }
  if (kind === 'ipv4') throw new UriError('invalid IP-literal');
  return `[${unescaped}]${port}`;
}

// An unbracketed host: its port is what follows the first colon (the last, for a postgres host list), checked
// before the whole host is unescaped by the host rules.
function parseRegNameHost(scheme, host) {
  const first = host.indexOf(':');
  if (first !== -1) {
    const last = host.lastIndexOf(':');
    const at = scheme === 'postgres' || scheme === 'postgresql' ? last : first;
    const colonPort = host.slice(at);
    if (!validOptionalPort(colonPort)) throw invalidPort(colonPort);
  }
  return unescapeBytes(host, 'host');
}

function parseHost(scheme, host) {
  const open = host.lastIndexOf('[');
  if (open > 0) throw new UriError('invalid IP-literal');
  return open === 0 ? parseBracketedHost(host) : parseRegNameHost(scheme, host);
}

// RFC 3986's userinfo alphabet, `@` allowed as Go allows it: unreserved, sub-delims, `:`, `%` and `@`.
function validUserinfo(s) {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    const alnum = (c >= 0x30 && c <= 0x39) || (c >= 0x41 && c <= 0x5a) || (c >= 0x61 && c <= 0x7a);
    if (!alnum && !"-._~!$&'()*+,;=:%@".includes(s[i])) return false;
  }
  return true;
}

/**
 * The host of an authority, as Go's parseAuthority leaves it: the part after the last `@` parsed as a host, then
 * the userinfo before it checked and its escapes decoded (the userinfo itself is no part of uri.parse's answer,
 * but a bad one is still an error, and the host's error comes first).
 */
export function parseAuthority(scheme, authority) {
  const at = authority.lastIndexOf('@');
  const host = parseHost(scheme, at < 0 ? authority : authority.slice(at + 1));
  if (at < 0) return host;
  const userinfo = authority.slice(0, at);
  if (!validUserinfo(userinfo)) throw new UriError('net/url: invalid userinfo');
  const colon = userinfo.indexOf(':');
  if (colon < 0) unescapeBytes(userinfo, 'user');
  else {
    unescapeBytes(userinfo.slice(0, colon), 'user');
    unescapeBytes(userinfo.slice(colon + 1), 'user');
  }
  return host;
}

/** A host split as Go's Hostname and Port split it: a valid trailing port off, brackets off an IP literal. */
export function splitHostPort(host) {
  let hostname = host;
  let port = '';
  const colon = host.lastIndexOf(':');
  if (colon !== -1 && validOptionalPort(host.slice(colon))) {
    hostname = host.slice(0, colon);
    port = host.slice(colon + 1);
  }
  if (hostname.startsWith('[') && hostname.endsWith(']')) hostname = hostname.slice(1, -1);
  return { hostname, port };
}
