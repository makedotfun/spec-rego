// L082-cidr: net.cidr_is_valid, net.cidr_contains, net.cidr_intersects (Go's net.ParseCIDR and ParseIP). Its row is
// in DESIGN.md "Leaves".
//
// An address is its bytes: 4 for IPv4, 16 for IPv6, as Go's parser returns them, so an IPv4 network and an IPv6
// network never contain or intersect one another, not even ::/0 and 0.0.0.0/0. A CIDR is those bytes with a prefix
// length in bits; host bits in the address are masked off before any comparison. net.cidr_contains also accepts a
// bare IP as its second operand, read as a host prefix (/32 or /128); net.cidr_intersects accepts CIDRs only.
// A malformed operand is an eval_builtin_error carrying Go's own message, "invalid CIDR address: <text>".

import { CODES, regoError } from '../core/errors.js';
import { defineBuiltin } from '../core/registry.js';

// One dotted-quad part: decimal, no leading zero unless the part is "0" itself, at most 255 (Go's parseIPv4).
function ipv4Part(text) {
  if (text.length === 0 || text.length > 3) return null;
  if (text.length > 1 && text[0] === '0') return null;
  let n = 0;
  for (const ch of text) {
    if (ch < '0' || ch > '9') return null;
    n = n * 10 + (ch.charCodeAt(0) - 48);
  }
  return n <= 255 ? n : null;
}

function parseIPv4(text) {
  const parts = text.split('.');
  if (parts.length !== 4) return null;
  const bytes = [];
  for (const part of parts) {
    const n = ipv4Part(part);
    if (n === null) return null;
    bytes.push(n);
  }
  return bytes;
}

// One 16-bit group: 1-4 hex digits.
function hexGroup(text) {
  if (text.length === 0 || text.length > 4) return null;
  let n = 0;
  for (const ch of text) {
    const c = ch.charCodeAt(0);
    let d;
    if (c >= 48 && c <= 57) d = c - 48;
    else if (c >= 97 && c <= 102) d = c - 87;
    else if (c >= 65 && c <= 70) d = c - 55;
    else return null;
    n = n * 16 + d;
  }
  return n;
}

// The groups of one side of an IPv6 address (no "::" inside); a trailing dotted quad counts as two groups.
function ipv6Side(text, allowV4) {
  if (text === '') return [];
  const parts = text.split(':');
  const groups = [];
  for (let i = 0; i < parts.length; i++) {
    if (allowV4 && i === parts.length - 1 && parts[i].includes('.')) {
      const v4 = parseIPv4(parts[i]);
      if (v4 === null) return null;
      groups.push(v4[0] * 256 + v4[1], v4[2] * 256 + v4[3]);
    } else {
      const g = hexGroup(parts[i]);
      if (g === null) return null;
      groups.push(g);
    }
  }
  return groups;
}

function parseIPv6(text) {
  const halves = text.split('::');
  if (halves.length > 2) return null;
  let groups;
  if (halves.length === 2) {
    const head = ipv6Side(halves[0], false);
    const tail = ipv6Side(halves[1], true);
    if (head === null || tail === null) return null;
    const missing = 8 - head.length - tail.length;
    if (missing < 1) return null;
    groups = [...head, ...Array(missing).fill(0), ...tail];
  } else {
    groups = ipv6Side(text, true);
    if (groups === null || groups.length !== 8) return null;
  }
  const bytes = [];
  for (const g of groups) bytes.push(Math.floor(g / 256), g % 256);
  return bytes;
}

/** parseIP(text): the address of the IP `text` ({bytes}), or null. */
export function parseIP(text) {
  if (typeof text !== 'string') return null;
  const bytes = text.includes(':') ? parseIPv6(text) : parseIPv4(text);
  return bytes === null ? null : { bytes };
}

function masked(bytes, bits) {
  return bytes.map((b, i) => {
    const keep = bits - i * 8;
    if (keep >= 8) return b;
    if (keep <= 0) return 0;
    return b & (256 - 2 ** (8 - keep));
  });
}

/** parseCIDR(text): the {ip, bits} prefix of the CIDR `text`, or null. `ip` is masked to the prefix. */
export function parseCIDR(text) {
  if (typeof text !== 'string') return null;
  const slash = text.lastIndexOf('/');
  if (slash < 0) return null;
  const ip = parseIP(text.slice(0, slash));
  if (ip === null) return null;
  const mask = text.slice(slash + 1);
  if (mask.length === 0 || mask.length > 3) return null;
  let bits = 0;
  for (const ch of mask) {
    if (ch < '0' || ch > '9') return null;
    bits = bits * 10 + (ch.charCodeAt(0) - 48);
  }
  if (bits > ip.bytes.length * 8) return null;
  return { ip: { bytes: masked(ip.bytes, bits) }, bits };
}

function prefixEqual(a, b, bits) {
  const ma = masked(a, bits);
  const mb = masked(b, bits);
  return ma.every((v, i) => v === mb[i]);
}

function cidrOrThrow(text) {
  const cidr = parseCIDR(text);
  if (cidr === null) throw regoError(CODES.evalBuiltin, `invalid CIDR address: ${text}`);
  return cidr;
}

function cidrContains(a, b) {
  const outer = cidrOrThrow(a);
  let inner = parseCIDR(b);
  if (inner === null) {
    const ip = parseIP(b);
    if (ip === null) throw regoError(CODES.evalBuiltin, `invalid CIDR address: ${b}`);
    inner = { ip, bits: ip.bytes.length * 8 };
  }
  if (outer.ip.bytes.length !== inner.ip.bytes.length) return false;
  if (outer.bits > inner.bits) return false;
  return prefixEqual(outer.ip.bytes, inner.ip.bytes, outer.bits);
}

function cidrIntersects(a, b) {
  const x = cidrOrThrow(a);
  const y = cidrOrThrow(b);
  if (x.ip.bytes.length !== y.ip.bytes.length) return false;
  return prefixEqual(x.ip.bytes, y.ip.bytes, Math.min(x.bits, y.bits));
}

defineBuiltin('net.cidr_is_valid', { fn: ([text]) => parseCIDR(text) !== null });
defineBuiltin('net.cidr_contains', { fn: ([a, b]) => cidrContains(a, b) });
defineBuiltin('net.cidr_intersects', { fn: ([a, b]) => cidrIntersects(a, b) });
