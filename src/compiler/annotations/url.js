// L095-annotations: what Go's net/url Parse refuses in a related resource's URL (OPA's parseRelatedResource). Only
// the refusal matters here: an invalid control character, a missing scheme before `:`, a colon in a relative
// reference's first segment, a bad host, port, userinfo or percent escape.

const isHex = (c) => /^[0-9a-fA-F]$/.test(c ?? '');
const isAlnum = (c) => /^[a-zA-Z0-9]$/.test(c);
const HOST_OK = '!$&\'()*+,;=:[]<>"-_.~';
const USERINFO_OK = '-._:~!$&\'()*+,;=%@';

/** The refusal of Go's unescape over `s` in `mode` ('host', 'path', 'fragment', 'userinfo'), or null. */
function unescapeError(s, mode) {
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i];
    if (c === '%') {
      if (!isHex(s[i + 1]) || !isHex(s[i + 2])) return `invalid URL escape "${s.slice(i, i + 3)}"`;
      if (mode === 'host' && Number.parseInt(s[i + 1], 16) < 8 && s.slice(i, i + 3) !== '%25') {
        return `invalid URL escape "${s.slice(i, i + 3)}"`;
      }
      i += 2;
    } else if (mode === 'host' && c.charCodeAt(0) < 0x80 && !isAlnum(c) && !HOST_OK.includes(c)) {
      return `invalid character "${c}" in host name`;
    }
  }
  return null;
}

/** Whether `port` is empty or `:` and digits. */
const validOptionalPort = (port) => port === '' || /^:[0-9]*$/.test(port);

/** The refusal of Go's parseHost, or null. */
function hostError(host) {
  if (host.startsWith('[')) {
    const i = host.lastIndexOf(']');
    if (i < 0) return 'missing \']\' in host';
    if (!validOptionalPort(host.slice(i + 1))) return `invalid port "${host.slice(i + 1)}" after host`;
  } else {
    const i = host.lastIndexOf(':');
    if (i !== -1 && !validOptionalPort(host.slice(i))) return `invalid port "${host.slice(i)}" after host`;
  }
  return unescapeError(host, 'host');
}

/** The refusal of Go's parseAuthority, or null. */
function authorityError(authority) {
  const at = authority.lastIndexOf('@');
  if (at < 0) return hostError(authority);
  const userinfo = authority.slice(0, at);
  if ([...userinfo].some((c) => !isAlnum(c) && !USERINFO_OK.includes(c))) return 'net/url: invalid userinfo';
  return unescapeError(userinfo, 'userinfo') ?? hostError(authority.slice(at + 1));
}

/** Go's getScheme: the scheme and the rest, or {error} for a `:` with nothing before it. */
function splitScheme(raw) {
  for (let i = 0; i < raw.length; i += 1) {
    const c = raw[i];
    if (/[a-zA-Z]/.test(c)) continue;
    if (/[0-9+.-]/.test(c)) {
      if (i === 0) return { scheme: '', rest: raw };
      continue;
    }
    if (c === ':') return i === 0 ? { error: 'missing protocol scheme' } : { scheme: raw.slice(0, i), rest: raw.slice(i + 1) };
    return { scheme: '', rest: raw };
  }
  return { scheme: '', rest: raw };
}

/** The refusal of Go's url.Parse(raw), or null when it parses. */
export function urlError(raw) {
  if ([...raw].some((c) => c.charCodeAt(0) < 0x20 || c.charCodeAt(0) === 0x7f)) {
    return 'net/url: invalid control character in URL';
  }
  const hash = raw.indexOf('#');
  const fragment = hash === -1 ? '' : raw.slice(hash + 1);
  const split = splitScheme(hash === -1 ? raw : raw.slice(0, hash));
  if (split.error !== undefined) return split.error;
  let rest = split.rest;
  const query = rest.indexOf('?');
  if (query !== -1) rest = rest.slice(0, query);
  let error = null;
  if (!rest.startsWith('/')) {
    if (split.scheme !== '') return unescapeError(fragment, 'fragment');
    if (rest.split('/')[0].includes(':')) return 'first path segment in URL cannot contain colon';
  } else if (rest.startsWith('//')) {
    const slash = rest.indexOf('/', 2);
    error = authorityError(slash === -1 ? rest.slice(2) : rest.slice(2, slash));
    rest = slash === -1 ? '' : rest.slice(slash);
  }
  return error ?? unescapeError(rest, 'path') ?? unescapeError(fragment, 'fragment');
}
