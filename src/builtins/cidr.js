// L082-cidr: net.cidr_is_valid, net.cidr_contains, net.cidr_intersects, written to Go's net.ParseCIDR,
// net.ParseIP and (*net.IPNet).Contains as OPA v1.23.0 calls them (v1/topdown/cidr.go). A CIDR is an address, a
// slash and a decimal prefix length (leading zeros in the length stand, a dotted mask does not); the network
// address is the address masked to the prefix. Dotted IPv4 rejects leading zeros in an octet; IPv6 is hex
// groups with at most one "::" and an optional dotted IPv4 tail; a zone is no part of either. Contains is
// Go's, with its family rule: an IPv4 or IPv4-mapped address is compared in four bytes, so it never matches a
// sixteen-byte network, and a plain IPv6 network contains a plain IPv6 network by prefix, which is how OPA
// keeps "::/80" containing itself although its last address is IPv4-mapped. The exports keep the textual
// family: parseIP answers four bytes for dotted text and sixteen for colon text, parseCIDR the masked network
// address in the same widths with `bits` the prefix length.

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

// The four bytes of a dotted IPv4 text, or null: four decimal octets, no leading zero on a longer octet.
function parseIPv4(text) {
  const parts = text.split('.');
  if (parts.length !== 4) return null;
  const bytes = [];
  for (const part of parts) {
    if (!/^[0-9]+$/.test(part) || (part.length > 1 && part[0] === '0')) return null;
    const value = Number(part);
    if (value > 255) return null;
    bytes.push(value);
  }
  return bytes;
}

// The sixteen bytes of an IPv6 text, or null. A dotted tail counts as the last two groups.
function parseIPv6(text) {
  if (!text.includes(':')) return null;
  let body = text;
  if (body.includes('.')) {
    const colon = body.lastIndexOf(':');
    const tail = colon < 0 ? null : parseIPv4(body.slice(colon + 1));
    if (tail === null) return null;
    const hi = ((tail[0] << 8) | tail[1]).toString(16);
    const lo = ((tail[2] << 8) | tail[3]).toString(16);
    body = `${body.slice(0, colon + 1)}${hi}:${lo}`;
  }
  const halves = body.split('::');
  if (halves.length > 2) return null;
  const side = (half) => {
    if (half === '') return [];
    const groups = [];
    for (const group of half.split(':')) {
      if (!/^[0-9a-fA-F]{1,4}$/.test(group)) return null;
      groups.push(parseInt(group, 16));
    }
    return groups;
  };
  const head = side(halves[0]);
  const tail = halves.length === 2 ? side(halves[1]) : [];
  if (head === null || tail === null) return null;
  if (halves.length === 1 && head.length !== 8) return null;
  if (halves.length === 2 && head.length + tail.length > 7) return null;
  const groups = [...head, ...Array(8 - head.length - tail.length).fill(0), ...tail];
  return groups.flatMap((group) => [group >> 8, group & 0xff]);
}

// parseIP(text): the address of the IP `text` ({bytes}, four for dotted text, sixteen for colon text), or null.
export function parseIP(text) {
  if (typeof text !== 'string') return null;
  const bytes = parseIPv4(text) ?? parseIPv6(text);
  return bytes === null ? null : { bytes };
}

// `bytes` with every bit past the first `bits` cleared.
function masked(bytes, bits) {
  return bytes.map((byte, index) => {
    const keep = bits - index * 8;
    if (keep >= 8) return byte;
    if (keep <= 0) return 0;
    return byte & (0xff << (8 - keep));
  });
}

// parseCIDR(text): the {ip, bits} prefix of the CIDR `text` (ip the masked network address), or null.
export function parseCIDR(text) {
  if (typeof text !== 'string') return null;
  const slash = text.indexOf('/');
  if (slash < 0) return null;
  const address = parseIP(text.slice(0, slash));
  const length = text.slice(slash + 1);
  if (address === null || !/^[0-9]+$/.test(length)) return null;
  let bits = 0;
  for (const digit of length) bits = Math.min(bits * 10 + (digit.charCodeAt(0) - 48), 129);
  if (bits > address.bytes.length * 8) return null;
  return { ip: masked(address.bytes, bits), bits };
}

// The four bytes of an IPv4 or IPv4-mapped address, or null for a plain IPv6 address (Go's IP.To4).
function to4(bytes) {
  if (bytes.length === 4) return bytes;
  const mapped = bytes.slice(0, 10).every((byte) => byte === 0) && bytes[10] === 0xff && bytes[11] === 0xff;
  return mapped ? bytes.slice(12) : null;
}

// Go's (*net.IPNet).Contains: the address in four bytes when it has a four-byte form, widths must agree.
function containsIP(net, bytes) {
  const ip = to4(bytes) ?? bytes;
  if (ip.length !== net.ip.length) return false;
  return masked(ip, net.bits).every((byte, index) => byte === net.ip[index]);
}

// A sixteen-byte network whose address is not IPv4-mapped (OPA's isPlainIPv6Net).
function isPlainIPv6Net(net) {
  return net.ip.length === 16 && to4(net.ip) === null;
}

// The last address of a network: its network address with every host bit set.
function lastIP(net) {
  return net.ip.map((byte, index) => {
    const keep = net.bits - index * 8;
    if (keep >= 8) return byte;
    if (keep <= 0) return 0xff;
    return byte | (0xff >> keep);
  });
}

// Whether network `a` contains every address of network `b`, as OPA's builtinNetCIDRContains decides it.
function containsNet(a, b) {
  if (isPlainIPv6Net(a) && isPlainIPv6Net(b)) {
    return a.bits <= b.bits && masked(b.ip, a.bits).every((byte, index) => byte === a.ip[index]);
  }
  return containsIP(a, b.ip) && containsIP(a, lastIP(b));
}

// The network an operand names, in OPA's words: a string, then a CIDR. OPA reads both operands of these
// builtins through the same helper, so a wrong type is always "operand 1", whichever side it sits on.
function netOperand(name, value) {
  operandOf(name, 1, value, 'string');
  const net = parseCIDR(value);
  if (net === null) throw builtinError(name, `invalid CIDR address: ${value}`);
  return net;
}

defineBuiltin('net.cidr_is_valid', {
  fn: ([value]) => typeof value === 'string' && parseCIDR(value) !== null,
});

defineBuiltin('net.cidr_contains', {
  fn: ([cidr, other]) => {
    const net = netOperand('net.cidr_contains', cidr);
    operandOf('net.cidr_contains', 1, other, 'string');
    const ip = parseIP(other);
    if (ip !== null) return containsIP(net, ip.bytes);
    const subnet = parseCIDR(other);
    if (subnet === null) {
      throw builtinError(
        'net.cidr_contains',
        `not a valid textual representation of an IP address or CIDR: ${other}`,
      );
    }
    return containsNet(net, subnet);
  },
});

defineBuiltin('net.cidr_intersects', {
  fn: ([a, b]) => {
    const netA = netOperand('net.cidr_intersects', a);
    const netB = netOperand('net.cidr_intersects', b);
    return containsIP(netA, netB.ip) || containsIP(netB, netA.ip);
  },
});
