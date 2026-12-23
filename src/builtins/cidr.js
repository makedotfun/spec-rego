// L082-cidr: net.cidr_is_valid, net.cidr_contains, net.cidr_intersects. Its row is in DESIGN.md "Leaves".
//
// OPA v1.23.0's three (v1/topdown/cidr.go) over Go's net.ParseCIDR and net.ParseIP, which in current Go are
// netip.ParseAddr plus a prefix length read by dtoi:
//
// - An address is dotted IPv4 (four decimal octets, no leading zero unless the octet is "0" itself, so
//   "010.1.2.3" is refused) or IPv6 (one-to-four hex digits a group, at most one "::", an embedded dotted
//   IPv4 only as the last 32 bits). A zone ("%eth0") is refused by both parsers, even though
//   netip.ParseAddr alone would take one.
// - A CIDR is "<address>/<prefix>": the first "/" splits it, the prefix is decimal digits only (dtoi takes
//   leading zeros, so "/08" and "/0008" are /8, but no sign, no space, nothing after the digits), at most
//   32 for IPv4 and 128 for IPv6. Host bits may be set; the network is the address masked to the prefix.
// - Families never mix, with one joining: an IPv4-mapped IPv6 address ("::ffff:1.2.3.4", in any notation
//   with those bytes) is the IPv4 address, and a mapped prefix of /96 or longer is the IPv4 prefix of
//   (bits - 96), so "::ffff:10.0.0.0/104" is 10.0.0.0/8 and contains "10.1.2.3" and "10.1.0.0/16". A mapped
//   prefix shorter than /96 masks the ffff away and is an ordinary IPv6 prefix ("::ffff:1.2.3.0/80" is
//   "::/80"). Otherwise "::/0" contains no IPv4 address or network, and "0.0.0.0/0" no IPv6 one.
// - net.cidr_contains: the first operand must be a CIDR (a bare address is the builtin error
//   "invalid CIDR address: <text>"); the second is tried as a bare IP first, then as a CIDR, and is the
//   builtin error "not a valid textual representation of an IP address or CIDR: <text>" when neither
//   parses. A CIDR contains a CIDR when the second's whole masked range lies in the first's, endpoints
//   included (a network contains itself, "::/80" included, whose last address is in mapped form).
// - net.cidr_intersects: both operands must be CIDRs (a bare address either side is "invalid CIDR
//   address: <text>", the first bad side reported); host bits are masked before the overlap test, so
//   "192.168.1.77/25" intersects "192.168.1.1/25" but not "192.168.1.200/25".
// - net.cidr_is_valid answers false for a non-string operand too, never an error. The other two refuse a
//   non-string with the operand type error, and OPA reads both operands through a helper that always
//   names operand 1, so a non-string second operand is still "operand 1 must be string but got ...".
//   The first operand is parsed whole before the second is looked at.
//
// The exports for the leaves below (L083-cidr-matches, L084-cidr-expand, L085-cidr-merge):
// parseIP(text) is {bytes} or null, parseCIDR(text) is {ip, bits} or null, where the byte array is the
// address (parseCIDR: the masked network address) in 4 bytes for IPv4, mapped forms included, and 16
// bytes for IPv6, and bits is the prefix length in that family (a mapped /104 reports 8). The length of
// the array is the family: compare only equal lengths.

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

// One IPv4 octet: "0", or a non-zero digit and up to two more (the value check below caps it at 255).
const OCTET = /^(?:0|[1-9][0-9]{0,2})$/;
const HEX_GROUP = /^[0-9a-fA-F]{1,4}$/;
const DIGITS = /^[0-9]+$/;

/** The four bytes of a dotted IPv4 address, or null. */
function parseIPv4(text) {
  const parts = text.split('.');
  if (parts.length !== 4 || parts.some((part) => !OCTET.test(part))) return null;
  const bytes = parts.map(Number);
  return bytes.some((byte) => byte > 255) ? null : bytes;
}

/** The groups of one side of an IPv6 address ("" is none), or null. */
function groupsOf(side) {
  if (side === '') return [];
  const parts = side.split(':');
  if (parts.some((part) => !HEX_GROUP.test(part))) return null;
  return parts.map((part) => parseInt(part, 16));
}

/** The sixteen bytes of an IPv6 address, or null. An embedded IPv4 tail becomes its two groups first. */
function parseIPv6(text) {
  let body = text;
  if (body.includes('.')) {
    const colon = body.lastIndexOf(':');
    const tail = colon < 0 ? null : parseIPv4(body.slice(colon + 1));
    if (tail === null) return null;
    const hi = ((tail[0] << 8) | tail[1]).toString(16);
    const lo = ((tail[2] << 8) | tail[3]).toString(16);
    body = `${body.slice(0, colon)}:${hi}:${lo}`;
  }
  const halves = body.split('::');
  if (halves.length > 2) return null;
  const left = groupsOf(halves[0]);
  const right = halves.length === 2 ? groupsOf(halves[1]) : [];
  if (left === null || right === null) return null;
  const given = left.length + right.length;
  // Without "::" all eight groups must be written; with it, it stands for at least one zero group.
  if (halves.length === 1 ? given !== 8 : given > 7) return null;
  const groups = [...left, ...Array(8 - given).fill(0), ...right];
  return groups.flatMap((group) => [group >> 8, group & 0xff]);
}

/** Whether sixteen bytes are the IPv4-mapped form ::ffff:a.b.c.d. */
function isMapped(bytes) {
  return bytes.length === 16 && bytes.slice(0, 10).every((byte) => byte === 0)
    && bytes[10] === 0xff && bytes[11] === 0xff;
}

/**
 * parseIP(text): the address of the IP `text` as {bytes}, or null. Go's net.ParseIP: an IPv4 or
 * IPv4-mapped IPv6 address is its four bytes, any other IPv6 address its sixteen; a zone, a prefix
 * length, or anything else trailing makes it null.
 */
export function parseIP(text) {
  if (typeof text !== 'string') return null;
  const bytes = text.includes(':') ? parseIPv6(text) : parseIPv4(text);
  if (bytes === null) return null;
  return { bytes: isMapped(bytes) ? bytes.slice(12) : bytes };
}

/** The prefix length of a CIDR's mask text (dtoi: digits, leading zeros taken), or null past `max`. */
function prefixOf(mask, max) {
  if (!DIGITS.test(mask)) return null;
  const digits = mask.replace(/^0+/, '');
  if (digits.length > 3) return null;
  const bits = digits === '' ? 0 : Number(digits);
  return bits > max ? null : bits;
}

/** `bytes` masked to its first `bits` bits, a new array of the same length. */
function masked(bytes, bits) {
  return bytes.map((byte, i) => {
    const keep = Math.min(8, Math.max(0, bits - i * 8));
    return byte & (0xff << (8 - keep)) & 0xff;
  });
}

/**
 * parseCIDR(text): the {ip, bits} prefix of the CIDR `text`, or null. Go's net.ParseCIDR: `ip` is the
 * masked network address, four bytes for IPv4 (a mapped prefix of /96 or more is the IPv4 prefix of
 * bits - 96) and sixteen for IPv6, `bits` the prefix length in that family.
 */
export function parseCIDR(text) {
  if (typeof text !== 'string') return null;
  const slash = text.indexOf('/');
  if (slash < 0) return null;
  const addr = text.slice(0, slash);
  const bytes = addr.includes(':') ? parseIPv6(addr) : parseIPv4(addr);
  if (bytes === null) return null;
  const bits = prefixOf(text.slice(slash + 1), bytes.length * 8);
  if (bits === null) return null;
  if (isMapped(bytes) && bits >= 96) return { ip: masked(bytes.slice(12), bits - 96), bits: bits - 96 };
  return { ip: masked(bytes, bits), bits };
}

/** Whether the first `bits` bits of two equal-length byte arrays agree. */
function samePrefix(a, b, bits) {
  return masked(a, bits).every((byte, i) => byte === masked(b, bits)[i]);
}

/** Whether prefix `outer` holds the address `bytes` (another family is simply not held). */
function holdsAddress(outer, bytes) {
  return outer.ip.length === bytes.length && samePrefix(outer.ip, bytes, outer.bits);
}

/** Whether prefix `outer` holds every address of prefix `inner`. */
function holdsPrefix(outer, inner) {
  return outer.bits <= inner.bits && holdsAddress(outer, inner.ip);
}

/** The CIDR of an operand, or OPA's errors: a non-string, then Go's "invalid CIDR address: <text>". */
function cidrOperand(name, value) {
  // OPA's helper names operand 1 for both sides; a non-string second operand reads so too.
  operandOf(name, 1, value, 'string');
  const cidr = parseCIDR(value);
  if (cidr === null) throw builtinError(name, `invalid CIDR address: ${value}`);
  return cidr;
}

defineBuiltin('net.cidr_is_valid', {
  fn: ([value]) => typeof value === 'string' && parseCIDR(value) !== null,
});

defineBuiltin('net.cidr_contains', {
  fn: ([a, b]) => {
    const outer = cidrOperand('net.cidr_contains', a);
    operandOf('net.cidr_contains', 1, b, 'string');
    const ip = parseIP(b);
    if (ip !== null) return holdsAddress(outer, ip.bytes);
    const inner = parseCIDR(b);
    if (inner === null) {
      throw builtinError('net.cidr_contains',
        `not a valid textual representation of an IP address or CIDR: ${b}`);
    }
    return holdsPrefix(outer, inner);
  },
});

defineBuiltin('net.cidr_intersects', {
  fn: ([a, b]) => {
    const first = cidrOperand('net.cidr_intersects', a);
    const second = cidrOperand('net.cidr_intersects', b);
    if (first.ip.length !== second.ip.length) return false;
    return samePrefix(first.ip, second.ip, Math.min(first.bits, second.bits));
  },
});
