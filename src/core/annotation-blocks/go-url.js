// Go 1.27's net/url.Parse (OPA v1.23.0 is built with go1.27.4), written again from its rules (DESIGN.md "Values": a
// builtin or an annotation that takes a URL reads it as OPA's Go does). The fragment is cut off at the first `#`,
// then the scheme (a letter, then letters, digits, `+-.`, up to a `:`), the query at the first `?`; what does not
// start with `/` is opaque under a scheme (no host, no path); `//` starts an authority up to the next `/`: userinfo
// before its last `@`, then the host: a `[` anywhere but first is an invalid IP-literal; a host that starts with `[`
// holds an IPv6 address up to its last `]`, else it is a name whose port, after its first
// `:` under http and https and after its last `:` under any other scheme or none, is digits only.
// Go's refusals are told as `parse "<url>": <why>`, the url being the part before the `#`, or all of it for a bad
// fragment.

import { quote } from '../text.js';
import { quoteBytes, utf8Bytes, utf8Text } from './characters.js';

// The address between the brackets of a URL's host, as Go's netip.ParseAddr reads it, for what it says when it does
// not: `ParseAddr("<in>"): <why>`, with ` (at "<rest>")` where Go points at a place.

const isDigit = (ch) => ch >= '0' && ch <= '9';

// What is wrong with the dotted fields `text`: [why, at], or null.
function dottedFault(text) {
  let [value, digits, dots] = [0, 0, 0];
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (isDigit(ch)) {
      if (digits === 1 && value === 0) return ['IPv4 field has octet with leading zero'];
      value = value * 10 + Number(ch);
      digits += 1;
      if (value > 255) return ['IPv4 field has value >255'];
    } else if (ch === '.') {
      if (i === 0 || i === text.length - 1 || text[i - 1] === '.') return ['IPv4 field must have at least one digit', text.slice(i)];
      if (dots === 3) return ['IPv4 address too long'];
      [value, digits, dots] = [0, 0, dots + 1];
    } else {
      return ['unexpected character', text.slice(i)];
    }
  }
  return dots < 3 ? ['IPv4 address too short'] : null;
}

// What follows a group: {rest, ellipsis}, or {fault}.
function afterGroup(rest, at, ellipsis) {
  if (rest[0] !== ':') return { fault: ['unexpected character, want colon', rest] };
  if (rest.length === 1) return { fault: ['colon must be followed by more characters', rest] };
  if (rest[1] !== ':') return { rest: rest.slice(1), ellipsis };
  return ellipsis >= 0 ? { fault: ['multiple :: in address', rest.slice(1)] } : { rest: rest.slice(2), ellipsis: at };
}

// What is wrong where an IPv6 address goes on dotted, `filled` bytes in.
function embeddedFault(rest, filled, ellipsis) {
  if (ellipsis < 0 && filled !== 12) return ['embedded IPv4 address must replace the final 2 fields of the address', rest];
  if (filled + 4 > 16) return ['too many hex fields to fit an embedded IPv4 at the end of the address', rest];
  return dottedFault(rest);
}

// What is wrong with the groups of an IPv6 address (its zone cut off), or null.
function groupsFault(text) {
  let ellipsis = text.startsWith('::') ? 0 : -1;
  let rest = ellipsis === 0 ? text.slice(2) : text;
  let filled = 0;
  if (ellipsis === 0 && rest === '') return null;
  while (filled < 16) {
    const digits = /^[0-9a-fA-F]*/.exec(rest)[0];
    if (digits.length > 4) return ['each group must have 4 or less digits', rest];
    if (digits.length === 0) return ['each colon-separated field must have at least one digit', rest];
    if (rest[digits.length] === '.') {
      const fault = embeddedFault(rest, filled, ellipsis);
      if (fault !== null) return fault;
      [rest, filled] = ['', filled + 4];
      break;
    }
    [rest, filled] = [rest.slice(digits.length), filled + 2];
    if (rest === '') break;
    const next = afterGroup(rest, filled, ellipsis);
    if (next.fault !== undefined) return next.fault;
    ({ rest, ellipsis } = next);
    if (rest === '') break;
  }
  if (rest !== '') return ['trailing garbage after address', rest];
  if (filled < 16) return ellipsis < 0 ? ['address string too short'] : null;
  return ellipsis >= 0 ? ['the :: must expand to at least one field of zeros'] : null;
}

// [why, at] for the address `text`, or null; `dotted` says an IPv4 address was read.
function faultOf(text) {
  const mark = /[.:%]/.exec(text)?.[0];
  if (mark === undefined) return { fault: ['unable to parse IP'] };
  if (mark === '%') return { fault: ['missing IPv6 address'] };
  if (mark === '.') return { fault: dottedFault(text), dotted: true };
  const percent = text.indexOf('%');
  if (percent === text.length - 1) return { fault: ['zone must be a non-empty string'] };
  return { fault: groupsFault(percent < 0 ? text : text.slice(0, percent)) };
}

/*
 * addressFault(text): why `text` is no address for the brackets of a host, in Go's words, or null: an IPv4 address
 * is `invalid IP-literal` there.
 */
function addressFault(text) {
  const { fault, dotted } = faultOf(text);
  if (fault === null) return dotted ? 'invalid IP-literal' : null;
  const [why, at] = fault;
  return `invalid host: ParseAddr(${quote(text)}): ${why}${at === undefined || at === '' ? '' : ` (at ${quote(at)})`}`;
}

/** What Go's url.Parse says of a text it refuses (its message is Go's). */
export class UrlFault extends Error {}

// The characters each part keeps unescaped, besides letters and digits (net/url's shouldEscape).
const MARKS = '-_.~';
const KEPT = {
  path: `${MARKS}$&+,/:;=@`,
  user: `${MARKS}$&+,;=`,
  fragment: `${MARKS}$&+,/:;=?@!()*`,
  host: `${MARKS}!$&'()*+,;=:[]<>"`,
};
const isAlnum = (byte) => (byte >= 48 && byte <= 57) || (byte >= 65 && byte <= 90) || (byte >= 97 && byte <= 122);
const escaped = (byte, part) => byte >= 128 || !(isAlnum(byte) || KEPT[part].includes(String.fromCharCode(byte)));

const HEX_PAIR = /^[0-9A-Fa-f]{2}$/;

// The byte of the escape at bytes[i]; a host takes no escape of a byte below 128 but `%25`, a zone only what a
// host may hold, a space, and `%25`.
function escapeAt(bytes, i, part) {
  const triple = bytes.slice(i, i + 3);
  const pair = String.fromCharCode(...triple.slice(1));
  const value = HEX_PAIR.test(pair) ? Number.parseInt(pair, 16) : -1;
  const refused = (part === 'host' && value < 128) || (part === 'zone' && value !== 32 && escaped(value, 'host'));
  if (value < 0 || (refused && pair !== '25')) throw new UrlFault(`invalid URL escape ${quoteBytes(triple)}`);
  return value;
}

// The bytes of `text` unescaped as the part of a URL it is.
function unescape(text, part) {
  const bytes = utf8Bytes(text);
  const out = [];
  const strict = part === 'host' || part === 'zone';
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] === 37) {
      out.push(escapeAt(bytes, i, part));
      i += 2;
      continue;
    }
    if (strict && bytes[i] < 128 && escaped(bytes[i], 'host')) throw new UrlFault(`invalid character ${quote(String.fromCharCode(bytes[i]))} in host name`);
    out.push(bytes[i]);
  }
  return out;
}

const hex = (byte) => `%${byte.toString(16).toUpperCase().padStart(2, '0')}`;
const escapePath = (bytes) => bytes.map((byte) => (escaped(byte, 'path') ? hex(byte) : String.fromCharCode(byte))).join('');

const validPort = (text) => /^(:[0-9]*)?$/.test(text);

function portOf(text) {
  if (!validPort(text)) throw new UrlFault(`invalid port ${quote(text)} after host`);
  return text;
}

// A host in brackets: an IPv6 address, a zone after `%25`, then an optional port.
function bracketed(host) {
  const close = host.lastIndexOf(']');
  if (close < 0) throw new UrlFault("missing ']' in host");
  const port = portOf(host.slice(close + 1));
  const name = host.slice(1, close);
  const zone = name.indexOf('%25');
  const parts = zone < 0 ? unescape(name, 'host') : [...unescape(name.slice(0, zone), 'host'), ...unescape(name.slice(zone), 'zone')];
  const address = utf8Text(parts);
  const fault = addressFault(address);
  if (fault !== null) throw new UrlFault(fault);
  return `[${address}]${port}`;
}

// The schemes whose host may hold one colon only (Go's strict colons): the port starts at its first.
const STRICT_COLONS = new Set(['http', 'https']);

function hostOf(scheme, host) {
  const open = host.lastIndexOf('[');
  if (open > 0) throw new UrlFault('invalid IP-literal');
  if (open === 0) return bracketed(host);
  const colon = STRICT_COLONS.has(scheme) ? host.indexOf(':') : host.lastIndexOf(':');
  if (colon >= 0) portOf(host.slice(colon));
  return utf8Text(unescape(host, 'host'));
}

const USERINFO = /^[A-Za-z0-9\-._:~!$&'()*+,;=%@]*$/;

// The host of an authority; its userinfo is only checked.
function authorityHost(scheme, authority) {
  const at = authority.lastIndexOf('@');
  const host = hostOf(scheme, authority.slice(at + 1));
  if (at < 0) return host;
  const userinfo = authority.slice(0, at);
  if (!USERINFO.test(userinfo)) throw new UrlFault('net/url: invalid userinfo');
  const colon = userinfo.indexOf(':');
  for (const piece of colon < 0 ? [userinfo] : [userinfo.slice(0, colon), userinfo.slice(colon + 1)]) unescape(piece, 'user');
  return host;
}

// [scheme, rest] of a URL with its fragment cut off.
function schemeOf(text) {
  if (text.startsWith(':')) throw new UrlFault('missing protocol scheme');
  const scheme = /^[A-Za-z][A-Za-z0-9+\-.]*:/.exec(text)?.[0];
  return scheme === undefined ? ['', text] : [scheme.slice(0, -1).toLowerCase(), text.slice(scheme.length)];
}

// [host, path as written] of what follows the scheme, the query cut off.
function locationOf(scheme, rest) {
  if (!rest.startsWith('/') && rest.split('/')[0].includes(':')) throw new UrlFault('first path segment in URL cannot contain colon');
  if (!rest.startsWith('//') || (scheme === '' && rest.startsWith('///'))) return ['', rest];
  const slash = rest.indexOf('/', 2);
  const authority = rest.slice(2, slash < 0 ? rest.length : slash);
  return [authorityHost(scheme, authority), slash < 0 ? '' : rest.slice(slash)];
}

// A URL with its fragment cut off, as Go's parse.
function body(text) {
  if (/[\u0000-\u001f\u007f]/.test(text)) throw new UrlFault('net/url: invalid control character in URL');
  if (text === '*') return { path: '*', rawPath: '' };
  const [scheme, afterScheme] = schemeOf(text);
  const mark = afterScheme.indexOf('?');
  const rest = mark < 0 ? afterScheme : afterScheme.slice(0, mark);
  const rawQuery = mark < 0 ? '' : afterScheme.slice(mark + 1);
  if (scheme !== '' && !rest.startsWith('/')) return { scheme, rawQuery };
  const [host, written] = locationOf(scheme, rest);
  const bytes = unescape(written, 'path');
  return { scheme, host, path: utf8Text(bytes), rawPath: escapePath(bytes) === written ? '' : written, rawQuery };
}

/**
 * parseUrl(text): the URL `text` as {scheme, host, path, rawPath, rawQuery, fragment} (path and fragment unescaped,
 * what is absent left out or empty); throws a UrlFault in Go's words.
 */
export function parseUrl(text) {
  const hash = text.indexOf('#');
  const before = hash < 0 ? text : text.slice(0, hash);
  const attempt = (url, work) => {
    try {
      return work();
    } catch (error) {
      if (error instanceof UrlFault) throw new UrlFault(`parse ${quote(url)}: ${error.message}`);
      throw error;
    }
  };
  const url = attempt(before, () => body(before));
  const fragment = hash < 0 ? '' : text.slice(hash + 1);
  return fragment === '' ? url : { ...url, fragment: attempt(text, () => utf8Text(unescape(fragment, 'fragment'))) };
}
