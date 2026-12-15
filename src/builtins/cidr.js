// L082-cidr: net.cidr_is_valid, net.cidr_contains, net.cidr_intersects. Its row is in DESIGN.md "Leaves".
//
// OPA v1.23.0 (topdown/net.go over Go's net.ParseCIDR / net.ParseIP): the first operand of
// cidr_contains and both of cidr_intersects must be CIDRs, and a bad one is the builtin error
// `invalid CIDR address: <text>` (Go's ParseError). cidr_contains' second operand may instead
// be a bare IP; only when it is neither a CIDR nor an IP does the CIDR error surface.
// A subnet is contained when its prefix is at least as long and the outer network contains
// the inner network address; intersects is either network containing the other's address.
// Host bits are masked off by ParseCIDR before either test. Family follows the text: a colon
// makes a 128-bit address, a dotted quad a 32-bit one, and Go's IPNet.Contains first folds a
// 4-in-6 address (::ffff:a.b.c.d) to its 4 bytes, so ::/0 contains no IPv4 network or address
// while a v4 network can contain a 4-in-6 subnet address. Parsing is Go's: IPv4 octets reject
// leading zeros, IPv6 groups are 1-4 hex digits with at most one `::` (which must stand for at
// least one group), an embedded dotted quad may close an IPv6 address, zones are refused, and
// the prefix length is bare decimal digits within the family's width.

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

// Go's dtoi over a whole field: decimal digits only, at least one, no sign or spaces.
function decimal(text) {
  if (!/^[0-9]+$/.test(text)) return null;
  const n = Number(text);
  return n > 1000000 ? null : n;
}

// A dotted quad as 4 bytes, or null: each octet 0-255 with no leading zero (Go's parseIPv4).
function parseIPv4(text) {
  const parts = text.split('.');
  if (parts.length !== 4) return null;
  const bytes = [];
  for (const part of parts) {
    const n = decimal(part);
    if (n === null || n > 255 || (part.length > 1 && part[0] === '0')) return null;
    bytes.push(n);
  }
  return bytes;
}

// The 16-bit groups of one side of an IPv6 text ('' is none), or null. A dotted quad is
// allowed only as the very last field of the whole address (`tail`), counting two groups.
function groupsOf(side, tail) {
  if (side === '') return [];
  const fields = side.split(':');
  const groups = [];
  for (let i = 0; i < fields.length; i++) {
    const field = fields[i];
    if (tail && i === fields.length - 1 && field.includes('.')) {
      const quad = parseIPv4(field);
      if (quad === null) return null;
      groups.push(quad[0] * 256 + quad[1], quad[2] * 256 + quad[3]);
    } else {
      if (!/^[0-9a-fA-F]{1,4}$/.test(field)) return null;
      groups.push(parseInt(field, 16));
    }
  }
  return groups;
}

// An IPv6 address as 16 bytes, or null (Go's parseIPv6).
function parseIPv6(text) {
  const cut = text.indexOf('::');
  let groups;
  if (cut < 0) {
    groups = groupsOf(text, true);
    if (groups === null || groups.length !== 8) return null;
  } else {
    if (text.indexOf('::', cut + 2) >= 0) return null;
    const head = groupsOf(text.slice(0, cut), false);
    const rest = groupsOf(text.slice(cut + 2), true);
    if (head === null || rest === null || head.length + rest.length > 7) return null;
    groups = [...head, ...Array(8 - head.length - rest.length).fill(0), ...rest];
  }
  return groups.flatMap((g) => [Math.floor(g / 256), g % 256]);
}

// parseIP(text): the address of the IP `text` ({bytes}, 4 for a dotted quad, 16 otherwise), or null.
export function parseIP(text) {
  const bytes = text.includes(':') ? parseIPv6(text) : parseIPv4(text);
  return bytes === null ? null : { bytes };
}

const maskByte = (ones, i) => (ones >= (i + 1) * 8 ? 255 : ones <= i * 8 ? 0 : 256 - 2 ** (8 - (ones - i * 8)));

// parseCIDR(text): the {ip, ones, bits} prefix of the CIDR `text` (ip the masked network
// address as {bytes}), or null when Go's net.ParseCIDR refuses it.
export function parseCIDR(text) {
  const cut = text.indexOf('/');
  if (cut < 0) return null;
  const addr = parseIP(text.slice(0, cut));
  const ones = decimal(text.slice(cut + 1));
  if (addr === null || ones === null) return null;
  const bits = addr.bytes.length * 8;
  if (ones > bits) return null;
  const bytes = addr.bytes.map((b, i) => b & maskByte(ones, i));
  return { ip: { bytes }, ones, bits };
}

// Go's IP.To4: a 4-byte address, or a 4-in-6 one, folds to its 4 bytes; anything else stays.
function to4(bytes) {
  if (bytes.length === 4) return bytes;
  const mapped = bytes.slice(0, 10).every((b) => b === 0) && bytes[10] === 255 && bytes[11] === 255;
  return mapped ? bytes.slice(12) : bytes;
}

// Go's IPNet.Contains: the (already masked) network holds the address, family lengths equal
// after the To4 fold.
function networkContains(network, ones, addrBytes) {
  const ip = to4(addrBytes);
  if (ip.length !== network.length) return false;
  return network.every((b, i) => (ip[i] & maskByte(ones, i)) === b);
}

function cidrOf(name, text) {
  const cidr = parseCIDR(text);
  if (cidr === null) throw builtinError(name, `invalid CIDR address: ${text}`);
  return cidr;
}

function cidrContains([a, b]) {
  const name = 'net.cidr_contains';
  const outer = cidrOf(name, operandOf(name, 1, a, 'string'));
  const text = operandOf(name, 2, b, 'string');
  const inner = parseCIDR(text);
  if (inner === null) {
    const ip = parseIP(text);
    if (ip === null) throw builtinError(name, `invalid CIDR address: ${text}`);
    return networkContains(outer.ip.bytes, outer.ones, ip.bytes);
  }
  return outer.ones <= inner.ones && networkContains(outer.ip.bytes, outer.ones, inner.ip.bytes);
}

function cidrIntersects([a, b]) {
  const name = 'net.cidr_intersects';
  const first = cidrOf(name, operandOf(name, 1, a, 'string'));
  const second = cidrOf(name, operandOf(name, 2, b, 'string'));
  return networkContains(first.ip.bytes, first.ones, second.ip.bytes)
    || networkContains(second.ip.bytes, second.ones, first.ip.bytes);
}

function cidrIsValid([a]) {
  return parseCIDR(operandOf('net.cidr_is_valid', 1, a, 'string')) !== null;
}

defineBuiltin('net.cidr_is_valid', { fn: cidrIsValid });
defineBuiltin('net.cidr_contains', { fn: cidrContains });
defineBuiltin('net.cidr_intersects', { fn: cidrIntersects });
