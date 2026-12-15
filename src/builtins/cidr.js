// L082-cidr: net.cidr_is_valid, net.cidr_contains, net.cidr_intersects (Go's net.ParseCIDR and ParseIP). Its row is
// in DESIGN.md "Leaves".
//
// OPA's netcidr* builtins (topdown/net.go) are thin wrappers over Go's net package, so this module reproduces
// Go's parsing exactly: a dotted quad has four decimal parts of 0-255 with no leading zero (a lone 0 aside); an
// IPv6 address has 1-4 hex digit groups, at most one "::" compression, an optional trailing dotted quad, and no
// zone. ParseCIDR splits at the first "/", parses the address, then a decimal mask length: 0-32 when the address
// is IPv4 or IPv4-mapped (::ffff:a.b.c.d, whose network is the 4-byte one), else 0-128. The network address is
// the address masked to that many bits; host bits in the written address are dropped, which is why
// cidr_intersects("10.1.2.3/24", ...) sees 10.1.2.0/24. A malformed CIDR is Go's error
// "invalid CIDR address: <text>", raised as eval_builtin_error under the builtin's name.
//
// cidr_contains(a, b): a must be a CIDR. b is read as a CIDR first; if that fails it is read as a bare IP, and
// only if that fails too is the CIDR error raised. A CIDR b is contained when both networks are the same family
// (same bit length), a's prefix is no longer than b's, and a's network contains b's network address; a bare IP
// b is contained by Go's IPNet.Contains, which reads an IPv4-mapped address as IPv4, so an IPv6 network never
// contains an IPv4 (or mapped) address and vice versa. cidr_intersects(a, b): both must be CIDRs (a bare
// address errors), different families never intersect, and same-family networks intersect exactly when either
// contains the other's network address. cidr_is_valid is ParseCIDR succeeding, never an error for a string.

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

const isDigit = (c) => c >= '0' && c <= '9';
const isHex = (c) => isDigit(c) || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F');

/** Go's parseIPv4: four strict decimal parts, or null. */
function parseIPv4(text) {
  const parts = text.split('.');
  if (parts.length !== 4) return null;
  const bytes = [];
  for (const part of parts) {
    if (part.length === 0 || part.length > 3) return null;
    if (part.length > 1 && part[0] === '0') return null;
    let n = 0;
    for (const c of part) {
      if (!isDigit(c)) return null;
      n = n * 10 + (c.charCodeAt(0) - 48);
    }
    if (n > 255) return null;
    bytes.push(n);
  }
  return bytes;
}

/** One side of an IPv6 address (no "::"): its 16-bit groups, a trailing dotted quad counting as two, or null. */
function parseGroups(text, allowQuad) {
  if (text === '') return [];
  const parts = text.split(':');
  const groups = [];
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (part.includes('.')) {
      if (!allowQuad || i !== parts.length - 1) return null;
      const quad = parseIPv4(part);
      if (quad === null) return null;
      groups.push((quad[0] << 8) | quad[1], (quad[2] << 8) | quad[3]);
      continue;
    }
    if (part.length === 0 || part.length > 4) return null;
    for (const c of part) if (!isHex(c)) return null;
    groups.push(parseInt(part, 16));
  }
  return groups;
}

/** Go's parseIPv6: eight groups with at most one "::" standing for at least one group of zeros, or null. */
function parseIPv6(text) {
  const halves = text.split('::');
  if (halves.length > 2) return null;
  let groups;
  if (halves.length === 2) {
    const left = parseGroups(halves[0], false);
    const right = parseGroups(halves[1], true);
    if (left === null || right === null) return null;
    if (left.length + right.length > 7) return null;
    groups = [...left, ...Array(8 - left.length - right.length).fill(0), ...right];
  } else {
    groups = parseGroups(text, true);
    if (groups === null || groups.length !== 8) return null;
  }
  const bytes = [];
  for (const g of groups) bytes.push(g >> 8, g & 0xff);
  return bytes;
}

/** The 4 bytes of an IPv4-mapped address (::ffff:a.b.c.d), or null when `bytes` is not one. */
function mapped4(bytes) {
  if (bytes.length !== 16) return null;
  for (let i = 0; i < 10; i++) if (bytes[i] !== 0) return null;
  if (bytes[10] !== 0xff || bytes[11] !== 0xff) return null;
  return bytes.slice(12);
}

// parseIP(text): the address of the IP `text` ({bytes}: 4 for a dotted quad, 16 for IPv6), or null.
export function parseIP(text) {
  if (typeof text !== 'string' || text === '') return null;
  const bytes = text.includes(':') ? parseIPv6(text) : parseIPv4(text);
  return bytes === null ? null : { bytes };
}

/** `bytes` masked to its first `ones` bits. */
function masked(bytes, ones) {
  return bytes.map((b, i) => {
    const keep = ones - i * 8;
    if (keep >= 8) return b;
    if (keep <= 0) return 0;
    return b & (0xff << (8 - keep));
  });
}

// parseCIDR(text): the {ip, bits} prefix of the CIDR `text`, or null. `ip` is the masked network address
// ({bytes}, 4 or 16 long), `bits` the prefix length, `total` the family size (32 or 128), and `host` the
// address as written ({bytes}, read as IPv4 when mapped).
export function parseCIDR(text) {
  if (typeof text !== 'string') return null;
  const slash = text.indexOf('/');
  if (slash < 0) return null;
  const addr = parseIP(text.slice(0, slash));
  if (addr === null) return null;
  const maskText = text.slice(slash + 1);
  if (maskText === '' || ![...maskText].every(isDigit)) return null;
  const ones = Number(maskText);
  const v4 = addr.bytes.length === 4 ? addr.bytes : mapped4(addr.bytes);
  const total = v4 !== null ? 32 : 128;
  if (ones > total) return null;
  const host = v4 !== null ? v4 : addr.bytes;
  return { ip: { bytes: masked(host, ones) }, bits: ones, total, host: { bytes: host } };
}

/** Go's IPNet.Contains for a parsed network and address bytes (a mapped address reads as IPv4). */
function containsIP(net, bytes) {
  const ip = mapped4(bytes) ?? bytes;
  if (ip.length !== net.ip.bytes.length) return false;
  return masked(ip, net.bits).every((b, i) => b === net.ip.bytes[i]);
}

function cidrOrThrow(name, text) {
  const net = parseCIDR(text);
  if (net === null) throw builtinError(name, `invalid CIDR address: ${text}`);
  return net;
}

function cidrContains([a, b]) {
  const name = 'net.cidr_contains';
  const net = cidrOrThrow(name, operandOf(name, 1, a, 'string'));
  operandOf(name, 2, b, 'string');
  const sub = parseCIDR(b);
  if (sub !== null) {
    if (sub.total !== net.total || net.bits > sub.bits) return false;
    return containsIP(net, sub.ip.bytes);
  }
  const ip = parseIP(b);
  if (ip === null) throw builtinError(name, `invalid CIDR address: ${b}`);
  return containsIP(net, ip.bytes);
}

function cidrIntersects([a, b]) {
  const name = 'net.cidr_intersects';
  const netA = cidrOrThrow(name, operandOf(name, 1, a, 'string'));
  const netB = cidrOrThrow(name, operandOf(name, 2, b, 'string'));
  if (netA.total !== netB.total) return false;
  return containsIP(netA, netB.ip.bytes) || containsIP(netB, netA.ip.bytes);
}

defineBuiltin('net.cidr_is_valid', {
  fn: ([a]) => parseCIDR(operandOf('net.cidr_is_valid', 1, a, 'string')) !== null,
});
defineBuiltin('net.cidr_contains', { fn: cidrContains });
defineBuiltin('net.cidr_intersects', { fn: cidrIntersects });
