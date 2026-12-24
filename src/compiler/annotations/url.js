// Go's net/url Parse and URL.String, as OPA reads a related resource's `ref` with them (net/url/url.go of the Go 1.27
// standard library, BSD-3-Clause, Copyright The Go Authors). `parseUrl(text)` is the URL's String(), or null when
// Parse refuses the text. Strings are handled as UTF-8 bytes, as Go does.

import { utf8Decode, utf8Encode } from './yaml-reader.js';

const ENCODE = { path: 1, pathSegment: 2, host: 3, zone: 4, userPassword: 5, queryComponent: 6, fragment: 7 };
const isAlnum = (c) => (c >= 0x30 && c <= 0x39) || (c >= 0x41 && c <= 0x5a) || (c >= 0x61 && c <= 0x7a);
const code = (s) => s.codePointAt(0);
const hex = (c) => (c >= 0x30 && c <= 0x39 ? c - 0x30 : c >= 0x61 && c <= 0x66 ? c - 0x61 + 10 : c >= 0x41 && c <= 0x46 ? c - 0x41 + 10 : -1);
const HOST_OK = new Set("!$&'()*+,;=:[]<>\"".split('').map(code));
const RESERVED = new Set('$&+,/:;=?@'.split('').map(code));

function shouldEscape(c, mode) {
  if (isAlnum(c)) return false;
  if ((mode === ENCODE.host || mode === ENCODE.zone) && HOST_OK.has(c)) return false;
  if ([0x2d, 0x5f, 0x2e, 0x7e].includes(c)) return false;
  if (RESERVED.has(c)) {
    switch (mode) {
      case ENCODE.path: return c === 0x3f;
      case ENCODE.pathSegment: return c === 0x2f || c === 0x3b || c === 0x2c || c === 0x3f;
      case ENCODE.userPassword: return c === 0x40 || c === 0x2f || c === 0x3f || c === 0x3a;
      case ENCODE.queryComponent: return true;
      case ENCODE.fragment: return false;
      default: break;
    }
  }
  if (mode === ENCODE.fragment && [0x21, 0x28, 0x29, 0x2a].includes(c)) return false;
  return true;
}

const PCT25 = (bytes, i) => bytes[i + 1] === 0x32 && bytes[i + 2] === 0x35;

// Whether the escape at bytes[i] (%XY, XY the hex digits a and b) is one Go refuses in a host or zone.
function badHostEscape(bytes, i, a, b, mode) {
  if (mode === ENCODE.host) return a < 8 && !PCT25(bytes, i);
  if (mode !== ENCODE.zone) return false;
  const v = a * 16 + b;
  return !PCT25(bytes, i) && v !== 0x20 && shouldEscape(v, ENCODE.host);
}

/** Go's unescape: the decoded text, or null for a bad escape. */
function unescape(s, mode) {
  const bytes = utf8Encode(s);
  const out = [];
  for (let i = 0; i < bytes.length; i += 1) {
    const c = bytes[i];
    if (c === 0x25) {
      const a = hex(bytes[i + 1] ?? -1);
      const b = hex(bytes[i + 2] ?? -1);
      if (a < 0 || b < 0 || badHostEscape(bytes, i, a, b, mode)) return null;
      out.push(a * 16 + b);
      i += 2;
    } else {
      if ((mode === ENCODE.host || mode === ENCODE.zone) && c < 0x80 && shouldEscape(c, mode)) return null;
      out.push(mode === ENCODE.queryComponent && c === 0x2b ? 0x20 : c);
    }
  }
  return utf8Decode(out);
}

function escape(s, mode) {
  let out = '';
  for (const c of utf8Encode(s)) {
    if (c === 0x20 && mode === ENCODE.queryComponent) out += '+';
    else if (shouldEscape(c, mode)) out += `%${c.toString(16).toUpperCase().padStart(2, '0')}`;
    else out += String.fromCharCode(c);
  }
  return out;
}

function validEncoded(s, mode) {
  for (const ch of s) {
    const c = code(ch);
    if ("!$&'()*+,;=:@[]%".includes(ch)) continue;
    if (c > 0x7f || shouldEscape(c, mode)) return false;
  }
  return true;
}

// Splits the scheme off: [scheme, rest], or null for "missing protocol scheme".
function getScheme(raw) {
  for (let i = 0; i < raw.length; i += 1) {
    const c = raw.charCodeAt(i);
    if (isAlnum(c) && !(c >= 0x30 && c <= 0x39)) continue;
    if ((c >= 0x30 && c <= 0x39) || c === 0x2b || c === 0x2d || c === 0x2e) {
      if (i === 0) return ['', raw];
    } else if (c === 0x3a) return i === 0 ? null : [raw.slice(0, i), raw.slice(i + 1)];
    else return ['', raw];
  }
  return ['', raw];
}

const validPort = (s) => s === '' || (s[0] === ':' && /^[0-9]*$/.test(s.slice(1)));

// net/netip.ParseAddr: only IPv6 (including a final dotted quad) may be bracketed.
// A single :: stands for at least one omitted group. The decoded zone must be non-empty.
function ipv6(hostname) {
  const percent = hostname.indexOf('%');
  if (percent === hostname.length - 1) return false;
  let ip = percent < 0 ? hostname : hostname.slice(0, percent);
  if (ip.includes('.')) {
    const last = ip.lastIndexOf(':');
    const octets = ip.slice(last + 1).split('.');
    if (octets.length !== 4 || !octets.every((s) => /^(?:0|[1-9]\d{0,2})$/.test(s) && Number(s) <= 255)) return false;
    ip = ip.slice(0, last + 1) + '0:0';
  }
  const halves = ip.split('::');
  if (halves.length > 2) return false;
  const groups = halves.flatMap((s) => s === '' ? [] : s.split(':'));
  if (!groups.every((g) => /^[a-fA-F0-9]{1,4}$/.test(g))) return false;
  return halves.length === 1 ? groups.length === 8 : groups.length < 8;
}

function parseHost(host, scheme) {
  const open = host.lastIndexOf('[');
  if (open > 0) return null;
  if (open === 0) {
    const i = host.lastIndexOf(']');
    if (i < 0 || !validPort(host.slice(i + 1))) return null;
    const raw = host.slice(1, i);
    const zone = raw.indexOf('%25');
    const addr = unescape(zone < 0 ? raw : raw.slice(0, zone), ENCODE.host);
    const suffix = zone < 0 ? '' : unescape(raw.slice(zone), ENCODE.zone);
    if (addr === null || suffix === null || !ipv6(addr + suffix)) return null;
    return `[${addr}${suffix}]${host.slice(i + 1)}`;
  }
  const i = scheme === 'http' || scheme === 'https' ? host.indexOf(':') : host.lastIndexOf(':');
  if (i !== -1 && !validPort(host.slice(i))) return null;
  return unescape(host, ENCODE.host);
}

const validUserinfo = (s) => [...s].every((ch) => isAlnum(code(ch)) || "-._:~!$&'()*+,;=%@".includes(ch));

function parseAuthority(authority, scheme) {
  const i = authority.lastIndexOf('@');
  const host = parseHost(i < 0 ? authority : authority.slice(i + 1), scheme);
  if (host === null) return null;
  if (i < 0) return { host, user: null };
  const info = authority.slice(0, i);
  if (!validUserinfo(info)) return null;
  const [name, ...rest] = info.split(':');
  const username = unescape(name, ENCODE.userPassword);
  const password = rest.length > 0 ? unescape(rest.join(':'), ENCODE.userPassword) : null;
  if (username === null || password === null && rest.length > 0) return null;
  return { host, user: { username, password } };
}

function escapedPath(u) {
  if (u.rawPath !== '' && validEncoded(u.rawPath, ENCODE.path) && unescape(u.rawPath, ENCODE.path) === u.path) return u.rawPath;
  return u.path === '*' ? '*' : escape(u.path, ENCODE.path);
}

function parseMain(raw) {
  if ([...raw].some((ch) => code(ch) < 0x20 || code(ch) === 0x7f)) return null;
  const u = { scheme: '', opaque: '', host: '', user: null, path: '', rawPath: '', forceQuery: false, rawQuery: '', omitHost: false };
  if (raw === '*') return { ...u, path: '*' };
  const split = getScheme(raw);
  if (split === null) return null;
  let rest = split[1];
  u.scheme = split[0].toLowerCase();
  if (rest.endsWith('?') && rest.split('?').length === 2) {
    u.forceQuery = true;
    rest = rest.slice(0, -1);
  } else if (rest.includes('?')) [rest, u.rawQuery] = [rest.slice(0, rest.indexOf('?')), rest.slice(rest.indexOf('?') + 1)];
  if (!rest.startsWith('/')) {
    if (u.scheme !== '') return { ...u, opaque: rest };
    if (rest.split('/')[0].includes(':')) return null;
  }
  if ((u.scheme !== '' || !rest.startsWith('///')) && rest.startsWith('//')) {
    const slash = rest.indexOf('/', 2);
    const authority = slash < 0 ? rest.slice(2) : rest.slice(2, slash);
    rest = slash < 0 ? '' : rest.slice(slash);
    const a = parseAuthority(authority, u.scheme);
    if (a === null) return null;
    u.host = a.host;
    u.user = a.user;
  } else if (u.scheme !== '' && rest.startsWith('/')) u.omitHost = true;
  const path = unescape(rest, ENCODE.path);
  if (path === null) return null;
  u.path = path;
  u.rawPath = escape(path, ENCODE.path) === rest ? '' : rest;
  return u;
}

function authority(u) {
  if (!((u.scheme !== '' || u.host !== '' || u.user !== null) && !(u.omitHost && u.host === '' && u.user === null))) return '';
  let out = u.host !== '' || u.path !== '' || u.user !== null ? '//' : '';
  if (u.user !== null) out += `${escape(u.user.username, ENCODE.userPassword)}${u.user.password === null ? '' : `:${escape(u.user.password, ENCODE.userPassword)}`}@`;
  return u.host !== '' ? out + escape(u.host, ENCODE.host) : out;
}

function format(u, fragment) {
  let out = u.scheme === '' ? '' : `${u.scheme}:`;
  if (u.opaque !== '') out += u.opaque;
  else {
    out += authority(u);
    const path = escapedPath(u);
    if (path !== '' && path[0] !== '/' && u.host !== '') out += '/';
    if (out === '' && path.split('/')[0].includes(':')) out += './';
    out += path;
  }
  if (u.forceQuery || u.rawQuery !== '') out += `?${u.rawQuery}`;
  return fragment === '' ? out : `${out}#${fragment}`;
}

// URL.ResolveReference works on escaped paths, so %2F is never a separator.
function resolvePath(base, ref) {
  const path = !ref ? base : ref.startsWith('/') ? ref : base.slice(0, base.lastIndexOf('/') + 1) + ref;
  if (!path) return '';
  const parts = path.split('/');
  const stack = [];
  for (const part of parts) {
    if (part === '..') stack.pop();
    else if (part !== '.') stack.push(part);
  }
  if (['.', '..'].includes(parts.at(-1))) stack.push('');
  const result = stack.join('/');
  return result.startsWith('/') ? result : '/' + result;
}

function inherit(u, base) {
  const absolute = u.scheme || u.host || u.user;
  if (!u.scheme) u.scheme = base.scheme;
  if (!absolute) {
    if (!u.path && !u.forceQuery && !u.rawQuery) u.rawQuery = base.rawQuery;
    if (!u.path && base.opaque) {
      u.opaque = base.opaque;
      return;
    }
    u.user = base.user;
    u.host = base.host;
  }
  u.rawPath = resolvePath(absolute ? '' : escapedPath(base), escapedPath(u));
  u.path = unescape(u.rawPath, ENCODE.path);
}

// JsonReference.Inherits clears the parent's fragment before URL resolution.
export function readUrl(text, base) {
  const hash = text.indexOf('#');
  const main = hash < 0 ? text : text.slice(0, hash);
  const frag = hash < 0 ? '' : text.slice(hash + 1);
  const u = parseMain(main);
  if (u === null) return null;
  const fragment = unescape(frag, ENCODE.fragment);
  if (fragment === null) return null;
  if (base) inherit(u, base);
  const escaped = validEncoded(frag, ENCODE.fragment) ? frag : escape(fragment, ENCODE.fragment);
  return { ...u, fragment, document: format(u, ''), text: format(u, escaped) };
}

/** The String() of the URL Go's url.Parse reads from text, or null when it refuses it. */
export const parseUrl = (text) => readUrl(text)?.text ?? null;
