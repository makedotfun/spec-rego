// L072-uri: uri.parse, uri.is_valid (Go's net/url). Its row is in DESIGN.md "Leaves".
//
// Go's net/url.Parse, as OPA's uri builtins use it. uri.parse answers an object of the parts that are
// present: scheme, hostname (port and IPv6 brackets stripped), port, path (percent-decoded), raw_path
// (the escaped path, kept as written where the writing carries meaning, as Go's EscapedPath answers),
// raw_query and fragment (percent-decoded); an opaque part (mailto:user@example.com) and userinfo are
// parsed and validated but not answered. uri.is_valid is whether the text parses as an absolute URI.
// A parse failure is eval_builtin_error with Go's message: `uri.parse: parse "<text>": <reason>`.

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { objectOf } from '../core/value.js';

const SUB_DELIMS = "!$&'()*+,;=";
const isAlpha = (ch) => (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z');
const isDigit = (ch) => ch >= '0' && ch <= '9';
const isHex = (ch) => isDigit(ch) || (ch >= 'a' && ch <= 'f') || (ch >= 'A' && ch <= 'F');

// Whether `ch` may stand unescaped in a path (Go's shouldEscape, encodePath).
function pathChar(ch) {
  return isAlpha(ch) || isDigit(ch) || '-._~'.includes(ch) || SUB_DELIMS.includes(ch) || ':@/'.includes(ch)
    || ch.codePointAt(0) > 0x7f;
}

const utf8 = (bytes) => {
  // Percent-decoded bytes read as UTF-8, Go's way: an invalid byte becomes one U+FFFD.
  let out = '';
  let i = 0;
  while (i < bytes.length) {
    const b = bytes[i];
    const size = b < 0x80 ? 1 : b >= 0xc2 && b <= 0xdf ? 2 : b >= 0xe0 && b <= 0xef ? 3
      : b >= 0xf0 && b <= 0xf4 ? 4 : 0;
    let cp = size === 0 ? -1 : size === 1 ? b : b & (0x7f >> size);
    for (let j = 1; cp >= 0 && j < size; j += 1) {
      const c = bytes[i + j];
      if (c === undefined || c < 0x80 || c > 0xbf) cp = -1;
      else cp = (cp << 6) | (c & 0x3f);
    }
    const min = size === 2 ? 0x80 : size === 3 ? 0x800 : 0x10000;
    if (size > 1 && (cp < min || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff))) cp = -1;
    if (cp < 0) {
      out += '�';
      i += 1;
    } else {
      out += String.fromCodePoint(cp);
      i += size;
    }
  }
  return out;
};

// The percent-decoded `text`, or null with `bad` set to the offending escape, as Go's unescape refuses it.
// In a host, only an escape of a sub-delim or ':' (or the brackets) is a valid writing.
function unescape(text, host = false) {
  const bytes = [];
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] !== '%') {
      for (const ch of text[i]) {
        const cp = ch.codePointAt(0);
        if (cp < 0x80) bytes.push(cp);
        else if (cp < 0x800) bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
        else if (cp < 0x10000) bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
        else bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
      }
      continue;
    }
    const esc = text.slice(i, i + 3);
    if (esc.length < 3 || !isHex(esc[1]) || !isHex(esc[2])) return { bad: esc };
    const byte = parseInt(esc.slice(1), 16);
    if (host && !SUB_DELIMS.includes(String.fromCharCode(byte)) && !':[]'.includes(String.fromCharCode(byte))) {
      return { bad: esc };
    }
    bytes.push(byte);
    i += 2;
  }
  return { text: utf8(bytes) };
}

// Go's EscapedPath of a decoded `path` whose writing was `raw`: the writing stands when every escape in it
// escapes a character that needs escaping (a '/' among them, which separates segments when decoded);
// otherwise the path is escaped afresh.
function escapedPath(path, raw) {
  if (raw !== '' && raw !== path) {
    let valid = true;
    for (let i = 0; i < raw.length && valid; i += 1) {
      if (raw[i] !== '%') continue;
      const ch = String.fromCharCode(parseInt(raw.slice(i + 1, i + 3), 16));
      if (ch !== '/' && pathChar(ch)) valid = false;
      i += 2;
    }
    if (valid) return raw;
  }
  let out = '';
  for (const ch of path) {
    if (pathChar(ch)) out += ch;
    else {
      const cp = ch.codePointAt(0);
      const bytes = cp < 0x80 ? [cp] : cp < 0x800 ? [0xc0 | (cp >> 6), 0x80 | (cp & 0x3f)]
        : [0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f)];
      out += bytes.map((b) => `%${b.toString(16).toUpperCase().padStart(2, '0')}`).join('');
    }
  }
  return out;
}

function parseURL(text) {
  const fail = (reason) => ({ error: `parse ${JSON.stringify(text)}: ${reason}` });
  for (const ch of text) {
    if (ch.codePointAt(0) < 0x20 || ch.codePointAt(0) === 0x7f) {
      return fail('net/url: invalid control character in URL');
    }
  }
  let rest = text;
  let fragment = '';
  const hash = rest.indexOf('#');
  if (hash >= 0) {
    const raw = rest.slice(hash + 1);
    rest = rest.slice(0, hash);
    const decoded = unescape(raw);
    if (decoded.bad !== undefined) return fail(`invalid URL escape ${JSON.stringify(decoded.bad)}`);
    fragment = decoded.text;
  }
  // The scheme: a letter, then letters, digits, '+', '-' or '.', up to a ':' before any '/', '?' or '#'.
  let scheme = '';
  for (let i = 0; i < rest.length; i += 1) {
    const ch = rest[i];
    if (isAlpha(ch) || (i > 0 && (isDigit(ch) || '+-.'.includes(ch)))) continue;
    if (ch === ':' && i > 0) {
      scheme = rest.slice(0, i).toLowerCase();
      rest = rest.slice(i + 1);
    }
    break;
  }
  let rawQuery = '';
  const q = rest.indexOf('?');
  if (q >= 0) {
    rawQuery = rest.slice(q + 1);
    rest = rest.slice(0, q);
  }
  let hostname = '';
  let port = '';
  let opaque = false;
  if (scheme !== '' && rest !== '' && !rest.startsWith('/')) opaque = true;
  else if (rest.startsWith('//')) {
    const after = rest.slice(2);
    const slash = after.indexOf('/');
    const authority = slash >= 0 ? after.slice(0, slash) : after;
    rest = slash >= 0 ? after.slice(slash) : '';
    let host = authority;
    const at = authority.lastIndexOf('@');
    if (at >= 0) {
      const userinfo = authority.slice(0, at);
      host = authority.slice(at + 1);
      for (let i = 0; i < userinfo.length; i += 1) {
        const ch = userinfo[i];
        if (ch === '%') {
          if (!isHex(userinfo[i + 1] ?? '') || !isHex(userinfo[i + 2] ?? '')) {
            return fail(`invalid URL escape ${JSON.stringify(userinfo.slice(i, i + 3))}`);
          }
          i += 2;
        } else if (!isAlpha(ch) && !isDigit(ch) && !'-._~'.includes(ch) && !SUB_DELIMS.includes(ch) && ch !== ':') {
          return fail('net/url: invalid userinfo');
        }
      }
    }
    // The host, with an optional :port; an IPv6 literal stands in brackets, a zone after %25.
    let hostOnly = host;
    if (host.startsWith('[')) {
      const close = host.indexOf(']');
      if (close < 0) return fail('missing ] in host');
      hostOnly = host.slice(1, close);
      const tail = host.slice(close + 1);
      if (tail !== '') {
        if (!tail.startsWith(':') || ![...tail.slice(1)].every(isDigit)) {
          return fail(`invalid port ${JSON.stringify(tail)} after host`);
        }
        port = tail.slice(1);
      }
      const zone = hostOnly.indexOf('%');
      if (zone >= 0) {
        if (!hostOnly.startsWith('%25', zone)) return fail(`invalid URL escape ${JSON.stringify(hostOnly.slice(zone, zone + 3))}`);
        hostname = hostOnly.slice(0, zone);
      } else hostname = hostOnly;
    } else {
      const colon = host.lastIndexOf(':');
      if (colon >= 0) {
        const tail = host.slice(colon);
        if (![...tail.slice(1)].every(isDigit)) return fail(`invalid port ${JSON.stringify(tail)} after host`);
        port = tail.slice(1);
        hostOnly = host.slice(0, colon);
      }
      for (const ch of hostOnly) {
        if (ch === ' ' || ch === '"' || ch === '<' || ch === '>' || ch === '^' || ch === '`'
          || ch === '{' || ch === '|' || ch === '}' || ch === '\\') {
          return fail(`invalid character ${JSON.stringify(ch)} in host name`);
        }
      }
      const decoded = unescape(hostOnly, true);
      if (decoded.bad !== undefined) return fail(`invalid URL escape ${JSON.stringify(decoded.bad)}`);
      hostname = decoded.text;
    }
  }
  let path = '';
  let rawPath = '';
  if (!opaque) {
    if (scheme === '') {
      const segment = rest.split('/')[0];
      if (segment.includes(':')) return fail(`first path segment in URL cannot contain colon ${JSON.stringify(segment)}`);
    }
    const decoded = unescape(rest);
    if (decoded.bad !== undefined) return fail(`invalid URL escape ${JSON.stringify(decoded.bad)}`);
    path = decoded.text;
    rawPath = path === '' ? '' : escapedPath(path, rest);
  }
  return { scheme, hostname, port, path, rawPath, rawQuery, fragment };
}

defineBuiltin('uri.parse', {
  fn: ([v]) => {
    operandOf('uri.parse', 1, v, 'string');
    const u = parseURL(v);
    if (u.error !== undefined) throw builtinError('uri.parse', u.error);
    const fields = [
      ['scheme', u.scheme], ['hostname', u.hostname], ['port', u.port], ['path', u.path],
      ['raw_path', u.rawPath], ['raw_query', u.rawQuery], ['fragment', u.fragment],
    ].filter(([, value]) => value !== '');
    return objectOf(fields);
  },
});

defineBuiltin('uri.is_valid', {
  fn: ([v]) => {
    operandOf('uri.is_valid', 1, v, 'string');
    const u = parseURL(v);
    return u.error === undefined && u.scheme !== '';
  },
});
