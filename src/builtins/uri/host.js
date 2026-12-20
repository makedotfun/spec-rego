// Authority parsing for L072-uri, following Go net/url's parseAuthority and parseHost as inferred from its
// behaviour: the host is checked before the userinfo, a bracketed host must be an IP literal (an IPv6
// address, optionally zoned; a plain IPv4 address is refused), and in a reg-name host the first colon
// starts the port, so a second colon makes the port invalid, except under the postgres schemes, where the
// last colon starts it. A '[' anywhere in the host starts the IP-literal reading and whatever precedes it
// is dropped from the host Go reports; a lone ']' is an ordinary reg-name character.

import { bytesToString, goQuote, unescapeToBytes } from './bytes.js';

/** Whether `port` is empty or a colon followed by ASCII digits only (possibly none). */
export function validOptionalPort(port) {
  if (port === '') return true;
  if (port[0] !== ':') return false;
  for (const ch of port.slice(1)) if (ch < '0' || ch > '9') return false;
  return true;
}

function ipv4Reason(s) {
  const parts = s.split('.');
  if (parts.length !== 4) return 'unable to parse IP';
  for (const part of parts) {
    if (!/^[0-9]+$/.test(part)) return 'unable to parse IP';
    if (part.length > 1 && part[0] === '0') return 'IPv4 field has octet with leading zero';
    if (Number(part) > 255) return 'IPv4 field has value >255';
  }
  return null;
}

function ipv6GroupsOk(s) {
  let text = s;
  if (text.includes('.')) {
    const colon = text.lastIndexOf(':');
    if (colon < 0 || ipv4Reason(text.slice(colon + 1)) !== null) return false;
    text = `${text.slice(0, colon + 1)}0:0`;
  }
  const halves = text.split('::');
  if (halves.length > 2) return false;
  let count = 0;
  for (const half of halves) {
    if (half === '') continue;
    for (const group of half.split(':')) {
      if (!/^[0-9a-fA-F]{1,4}$/.test(group)) return false;
      count += 1;
    }
  }
  return halves.length === 2 ? count <= 7 : count === 8;
}

/** Throws Go's error unless `hostname` (already unescaped) is an IPv6 literal, zoned or not. */
function checkIPLiteral(hostname) {
  const zoneAt = hostname.indexOf('%');
  const addr = zoneAt < 0 ? hostname : hostname.slice(0, zoneAt);
  const fail = (reason) => {
    throw new Error(`invalid host: ParseAddr(${goQuote(hostname)}): ${reason}`);
  };
  if (zoneAt >= 0 && zoneAt === hostname.length - 1) fail('zone must be a non-empty string');
  if (!addr.includes(':')) {
    const reason = ipv4Reason(addr);
    if (reason === null) throw new Error('invalid IP-literal');
    fail(reason);
  }
  if (!ipv6GroupsOk(addr)) {
    const tail = addr.slice(addr.lastIndexOf(':') + 1);
    fail(tail.includes('.') ? ipv4Reason(tail) ?? 'unable to parse IP' : 'unable to parse IP');
  }
}

function bracketedHost(host, open) {
  const close = host.lastIndexOf(']');
  if (close < 0) throw new Error("missing ']' in host");
  const colonPort = host.slice(close + 1);
  if (!validOptionalPort(colonPort)) throw new Error(`invalid port ${goQuote(colonPort)} after host`);
  unescapeToBytes(colonPort, 'host');
  const hostname = host.slice(open + 1, close);
  const zoneAt = hostname.indexOf('%25');
  const unescaped = zoneAt >= 0
    ? bytesToString(unescapeToBytes(hostname.slice(0, zoneAt), 'host'))
      + bytesToString(unescapeToBytes(hostname.slice(zoneAt), 'zone'))
    : bytesToString(unescapeToBytes(hostname, 'host'));
  checkIPLiteral(unescaped);
  return `[${unescaped}]${colonPort}`;
}

function regNameHost(scheme, host) {
  const first = host.indexOf(':');
  if (first !== -1) {
    const last = host.lastIndexOf(':');
    const at = last !== first && (scheme === 'postgres' || scheme === 'postgresql') ? last : first;
    const colonPort = host.slice(at);
    if (!validOptionalPort(colonPort)) throw new Error(`invalid port ${goQuote(colonPort)} after host`);
  }
  return bytesToString(unescapeToBytes(host, 'host'));
}

/** Go's parseHost: the host as Go stores it (unescaped, brackets kept around an IP literal). */
export function parseHost(scheme, host) {
  const open = host.lastIndexOf('[');
  return open === -1 ? regNameHost(scheme, host) : bracketedHost(host, open);
}

const USERINFO_OK = "-._~!$&'()*+,;=:%@";

function validUserinfo(s) {
  for (const ch of s) {
    const ok = (ch >= 'A' && ch <= 'Z') || (ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9')
      || USERINFO_OK.includes(ch);
    if (!ok) return false;
  }
  return true;
}

/**
 * Go's parseAuthority: the host (checked first, so its error wins), with the userinfo then checked and
 * unescaped for validity. The userinfo itself is not among the components uri.parse reports.
 */
export function parseAuthority(scheme, authority) {
  const at = authority.lastIndexOf('@');
  const host = parseHost(scheme, at < 0 ? authority : authority.slice(at + 1));
  if (at < 0) return host;
  const userinfo = authority.slice(0, at);
  if (!validUserinfo(userinfo)) throw new Error('net/url: invalid userinfo');
  const colon = userinfo.indexOf(':');
  if (colon < 0) unescapeToBytes(userinfo, 'user');
  else {
    unescapeToBytes(userinfo.slice(0, colon), 'user');
    unescapeToBytes(userinfo.slice(colon + 1), 'user');
  }
  return host;
}

/** Go's Hostname and Port of a stored host: the last colon's valid port, and brackets, come off. */
export function splitHostPort(host) {
  let name = host;
  let port = '';
  const colon = host.lastIndexOf(':');
  if (colon !== -1 && validOptionalPort(host.slice(colon))) {
    name = host.slice(0, colon);
    port = host.slice(colon + 1);
  }
  if (name.startsWith('[') && name.endsWith(']')) name = name.slice(1, -1);
  return [name, port];
}
