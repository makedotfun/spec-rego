import { asString, ParseError, quoteBytes, unescapeBytes } from './bytes.js';
import { validateIPLiteral } from './ip-literal.js';

const INVALID_USERINFO = /[^a-zA-Z0-9_.~!$&'()*+,;=:%@-]/;
const OPTIONAL_PORT = /^(?::[0-9]*)?$/;

function checkPort(suffix) {
  if (!OPTIONAL_PORT.test(suffix)) {
    throw new ParseError('invalid port ' + quoteBytes(suffix) + ' after host');
  }
}

function bracketedHost(host) {
  const close = host.lastIndexOf(']');
  if (close < 0) throw new ParseError("missing ']' in host");
  const suffix = host.slice(close + 1);
  checkPort(suffix);
  const raw = host.slice(1, close);
  const zoneAt = raw.indexOf('%25');
  const address = zoneAt < 0 ? unescapeBytes(raw, 'host')
    : unescapeBytes(raw.slice(0, zoneAt), 'host') + unescapeBytes(raw.slice(zoneAt), 'zone');
  validateIPLiteral(address);
  return '[' + address + ']' + suffix;
}

function parseHost(host, scheme) {
  const bracket = host.lastIndexOf('[');
  if (bracket > 0) throw new ParseError('invalid IP-literal');
  if (bracket === 0) return bracketedHost(host);
  const strictColons = scheme === 'http' || scheme === 'https';
  const colon = strictColons ? host.indexOf(':') : host.lastIndexOf(':');
  if (colon >= 0) checkPort(host.slice(colon));
  return unescapeBytes(host, 'host');
}

export function parseAuthority(authority, scheme) {
  const at = authority.lastIndexOf('@');
  const host = parseHost(authority.slice(at + 1), scheme);
  if (at >= 0) {
    const userinfo = authority.slice(0, at);
    if (INVALID_USERINFO.test(userinfo)) throw new ParseError('net/url: invalid userinfo');
    const colon = userinfo.indexOf(':');
    unescapeBytes(colon < 0 ? userinfo : userinfo.slice(0, colon));
    if (colon >= 0) unescapeBytes(userinfo.slice(colon + 1));
  }
  const colon = host.lastIndexOf(':');
  const hasPort = colon >= 0 && OPTIONAL_PORT.test(host.slice(colon));
  let hostname = hasPort ? host.slice(0, colon) : host;
  if (hostname.startsWith('[') && hostname.endsWith(']')) hostname = hostname.slice(1, -1);
  return { hostname: asString(hostname), port: hasPort ? host.slice(colon + 1) : '' };
}
