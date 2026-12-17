// L072-uri: Go net/url.Parse and URL.Hostname/Port as OPA's uri.parse and uri.is_valid use
// them, with Go's net/url and net/netip error text. ./uri/codec.js holds escaping modes and
// ./uri/ipaddr.js holds netip.ParseAddr; this file is the URL split and its errors.

import { quote } from '../../core/text.js';
import { parseAddrErr } from './ipaddr.js';
import { escapePath, unescapeText } from './codec.js';

const USERINFO = new Set("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._:~!$&'()*+,;=%@");

function validOptionalPort(port) {
  if (port === '') return true;
  if (port[0] !== ':') return false;
  for (let i = 1; i < port.length; i += 1) {
    const c = port.charCodeAt(i);
    if (c < 48 || c > 57) return false;
  }
  return true;
}

function validUserinfo(s) {
  for (const r of s) {
    if (!USERINFO.has(r)) return false;
  }
  return true;
}

function parseHost(scheme, host) {
  const open = host.lastIndexOf('[');
  if (open > 0) return { error: 'invalid IP-literal' };
  if (open === 0) return parseBracketHost(host);
  let i = host.indexOf(':');
  if (i !== -1) {
    const last = host.lastIndexOf(':');
    if (last !== i && scheme !== 'http' && scheme !== 'https') i = last;
    const colonPort = host.slice(i);
    if (!validOptionalPort(colonPort)) return { error: `invalid port ${quote(colonPort)} after host` };
  }
  const res = unescapeText(host, 'host');
  if (res.error !== undefined) return { error: res.error };
  return { host: res.value };
}

function parseBracketHost(host) {
  const close = host.lastIndexOf(']');
  if (close < 0) return { error: "missing ']' in host" };
  const colonPort = host.slice(close + 1);
  if (!validOptionalPort(colonPort)) return { error: `invalid port ${quote(colonPort)} after host` };
  const portRes = unescapeText(colonPort, 'host');
  if (portRes.error !== undefined) return { error: portRes.error };
  const inside = host.slice(1, close);
  const zoneAt = inside.indexOf('%25');
  let hostname;
  if (zoneAt >= 0) {
    const hp = unescapeText(inside.slice(0, zoneAt), 'host');
    if (hp.error !== undefined) return { error: hp.error };
    const zp = unescapeText(inside.slice(zoneAt), 'zone');
    if (zp.error !== undefined) return { error: zp.error };
    hostname = hp.value + zp.value;
  } else {
    const hp = unescapeText(inside, 'host');
    if (hp.error !== undefined) return { error: hp.error };
    hostname = hp.value;
  }
  const addr = parseAddrErr(hostname);
  if (addr !== 'v4' && addr !== 'v6') return { error: `invalid host: ${addr}` };
  if (addr === 'v4') return { error: 'invalid IP-literal' };
  return { host: `[${hostname}]${portRes.value}` };
}

function parseAuthority(scheme, authority) {
  const at = authority.lastIndexOf('@');
  const hostPart = at < 0 ? authority : authority.slice(at + 1);
  const hr = parseHost(scheme, hostPart);
  if (hr.error !== undefined) return { error: hr.error };
  if (at < 0) return { host: hr.host };
  const userinfo = authority.slice(0, at);
  if (!validUserinfo(userinfo)) return { error: 'net/url: invalid userinfo' };
  const parts = userinfo.includes(':') ? [userinfo.slice(0, userinfo.indexOf(':')), userinfo.slice(userinfo.indexOf(':') + 1)] : [userinfo];
  for (const part of parts) {
    const u = unescapeText(part, 'user');
    if (u.error !== undefined) return { error: u.error };
  }
  return { host: hr.host };
}

function getScheme(raw) {
  for (let i = 0; i < raw.length; i += 1) {
    const c = raw.charCodeAt(i);
    if ((c >= 97 && c <= 122) || (c >= 65 && c <= 90)) continue;
    if ((c >= 48 && c <= 57) || c === 43 || c === 45 || c === 46) {
      if (i === 0) return { scheme: '', rest: raw };
      continue;
    }
    if (c === 58) {
      if (i === 0) return { error: 'missing protocol scheme' };
      return { scheme: raw.slice(0, i), rest: raw.slice(i + 1) };
    }
    return { scheme: '', rest: raw };
  }
  return { scheme: '', rest: raw };
}

function setPath(url, p) {
  const r = unescapeText(p, 'path');
  if (r.error !== undefined) return r.error;
  url.path = r.value;
  url.rawPath = p === escapePath(url.path) ? '' : p;
  return null;
}

function splitQuery(url, rest) {
  if (rest.endsWith('?') && rest.split('?').length === 2) return rest.slice(0, -1);
  const q = rest.indexOf('?');
  if (q < 0) return rest;
  url.rawQuery = rest.slice(q + 1);
  return rest.slice(0, q);
}

function splitAuthority(url, rest) {
  let auth = rest.slice(2);
  let pathRest = '';
  const slash = auth.indexOf('/');
  if (slash >= 0) {
    pathRest = auth.slice(slash);
    auth = auth.slice(0, slash);
  }
  const ar = parseAuthority(url.scheme, auth);
  if (ar.error !== undefined) return { error: ar.error };
  url.host = ar.host;
  return { rest: pathRest };
}

function parseNoFragment(raw) {
  const url = { scheme: '', host: '', path: '', rawPath: '', rawQuery: '', fragment: '', opaque: '' };
  for (let i = 0; i < raw.length; i += 1) {
    const c = raw.charCodeAt(i);
    if (c < 32 || c === 127) return { error: 'net/url: invalid control character in URL' };
  }
  if (raw === '*') {
    url.path = '*';
    return { url };
  }
  const sc = getScheme(raw);
  if (sc.error !== undefined) return { error: sc.error };
  url.scheme = sc.scheme.toLowerCase();
  let rest = splitQuery(url, sc.rest);
  if (!rest.startsWith('/')) {
    if (url.scheme !== '') {
      url.opaque = rest;
      return { url };
    }
    const segment = rest.split('/')[0];
    if (segment.includes(':')) return { error: 'first path segment in URL cannot contain colon' };
  }
  if ((url.scheme !== '' || !rest.startsWith('///')) && rest.startsWith('//')) {
    const a = splitAuthority(url, rest);
    if (a.error !== undefined) return { error: a.error };
    rest = a.rest;
  }
  const pathError = setPath(url, rest);
  if (pathError !== null) return { error: pathError };
  return { url };
}

/** parseURL(raw): the pieces uri.parse exposes, or an Error-shaped message (without name). */
export function parseURL(raw) {
  const hash = raw.indexOf('#');
  const before = hash < 0 ? raw : raw.slice(0, hash);
  const frag = hash < 0 ? '' : raw.slice(hash + 1);
  const res = parseNoFragment(before);
  if (res.error !== undefined) return { error: `parse ${quote(before)}: ${res.error}` };
  if (frag !== '') {
    const fr = unescapeText(frag, 'fragment');
    if (fr.error !== undefined) return { error: `parse ${quote(raw)}: ${fr.error}` };
    res.url.fragment = fr.value;
  }
  return res;
}

export function hostnameOf(host) {
  let h = host;
  const colon = h.lastIndexOf(':');
  if (colon !== -1 && validOptionalPort(h.slice(colon))) h = h.slice(0, colon);
  if (h.startsWith('[') && h.endsWith(']')) h = h.slice(1, -1);
  return h;
}

export function portOf(host) {
  const colon = host.lastIndexOf(':');
  if (colon !== -1 && validOptionalPort(host.slice(colon))) return host.slice(colon + 1);
  return '';
}
