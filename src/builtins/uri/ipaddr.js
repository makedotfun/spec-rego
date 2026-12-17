// L072-uri: Go's net/netip.ParseAddr as parsed hosts need it: IPv4 and IPv6 validation with
// netip's exact error strings ("ParseAddr(\"...\"): message (at \"...\")"). Returns 'v4' or
// 'v6' for a valid address, else the error text.
import { quote } from '../../core/text.js';

function addrError(input, message, at) {
  const where = at === undefined ? '' : ` (at ${quote(at)})`;
  return `ParseAddr(${quote(input)}): ${message}${where}`;
}

function parseIPv4Fields(input, s) {
  let val = 0;
  let pos = 0;
  let digLen = 0;
  for (let i = 0; i < s.length; i += 1) {
    const c = s.charCodeAt(i);
    if (c >= 48 && c <= 57) {
      if (digLen === 1 && val === 0) return addrError(input, 'IPv4 field has octet with leading zero');
      val = val * 10 + (c - 48);
      digLen += 1;
      if (val > 255) return addrError(input, 'IPv4 field has value >255');
    } else if (c === 46) {
      if (i === 0 || i === s.length - 1 || s[i - 1] === '.') {
        return addrError(input, 'IPv4 field must have at least one digit', s.slice(i));
      }
      if (pos === 3) return addrError(input, 'IPv4 address too long');
      pos += 1;
      val = 0;
      digLen = 0;
    } else {
      return addrError(input, 'unexpected character', s.slice(i));
    }
  }
  if (pos < 3) return addrError(input, 'IPv4 address too short');
  return null;
}

const hexDigit = (c) => {
  if (c >= 48 && c <= 57) return c - 48;
  if (c >= 97 && c <= 102) return c - 87;
  if (c >= 65 && c <= 70) return c - 55;
  return -1;
};

function scanHexGroup(input, s) {
  let off = 0;
  let acc = 0;
  for (; off < s.length; off += 1) {
    const v = hexDigit(s.charCodeAt(off));
    if (v < 0) break;
    acc = (acc << 4) + v;
    if (off > 3) return { error: addrError(input, 'each group must have 4 or less digits', s) };
    if (acc > 65535) return { error: addrError(input, 'IPv6 field has value >=2^16', s) };
  }
  if (off === 0) {
    return { error: addrError(input, 'each colon-separated field must have at least one digit', s) };
  }
  return { off, acc };
}

function embeddedCheck(input, s, zone, i, ellipsis) {
  if (ellipsis < 0 && i !== 12) {
    return addrError(input, 'embedded IPv4 address must replace the final 2 fields of the address', s);
  }
  if (i + 4 > 16) {
    return addrError(input, 'too many hex fields to fit an embedded IPv4 at the end of the address', s);
  }
  let end = input.length;
  if (zone.length > 0) end -= zone.length + 1;
  return parseIPv4Fields(input, input.slice(end - s.length, end));
}

function initialIPv6(input) {
  let s = input;
  let zone = '';
  const pct = s.indexOf('%');
  if (pct !== -1) {
    zone = s.slice(pct + 1);
    s = s.slice(0, pct);
    if (zone === '') return { error: addrError(input, 'zone must be a non-empty string') };
  }
  let ellipsis = -1;
  if (s.startsWith('::')) {
    ellipsis = 0;
    s = s.slice(2);
    if (s.length === 0) return { empty: true };
  }
  return { s, zone, ellipsis };
}

function parseIPv6(input) {
  const init = initialIPv6(input);
  if (init.error !== undefined) return init.error;
  if (init.empty) return null;
  let s = init.s;
  const zone = init.zone;
  let ellipsis = init.ellipsis;
  let i = 0;
  while (i < 16) {
    const g = scanHexGroup(input, s);
    if (g.error !== undefined) return g.error;
    if (g.off < s.length && s[g.off] === '.') {
      const err = embeddedCheck(input, s, zone, i, ellipsis);
      if (err !== null) return err;
      s = '';
      i += 4;
      break;
    }
    i += 2;
    s = s.slice(g.off);
    if (s.length === 0) break;
    if (s[0] !== ':') return addrError(input, 'unexpected character, want colon', s);
    if (s.length === 1) return addrError(input, 'colon must be followed by more characters', s);
    s = s.slice(1);
    if (s[0] === ':') {
      if (ellipsis >= 0) return addrError(input, 'multiple :: in address', s);
      ellipsis = i;
      s = s.slice(1);
      if (s.length === 0) break;
    }
  }
  if (s.length !== 0) return addrError(input, 'trailing garbage after address', s);
  if (i < 16) {
    if (ellipsis < 0) return addrError(input, 'address string too short');
  } else if (ellipsis >= 0) {
    return addrError(input, 'the :: must expand to at least one field of zeros');
  }
  return null;
}

export function parseAddrErr(text) {
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (c === '.') {
      const err = parseIPv4Fields(text, text);
      return err === null ? 'v4' : err;
    }
    if (c === ':') {
      const err = parseIPv6(text);
      return err === null ? 'v6' : err;
    }
    if (c === '%') return addrError(text, 'missing IPv6 address');
  }
  return addrError(text, 'unable to parse IP');
}
