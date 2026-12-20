// L082-cidr: net.cidr_is_valid, net.cidr_contains, net.cidr_intersects (Go's net.ParseCIDR and ParseIP). Its row is
// in DESIGN.md "Leaves".
//
// The address grammar is Go's, not the looser one many parsers accept. An IPv4 address is four decimal octets,
// each 0-255, with no leading zero on a multi-digit octet ("010.0.0.1" is not an address) and nothing else: no
// sign, no space, no trailing dot, no short form. An IPv6 address is eight 1-4 digit hex groups, with "::" at
// most once standing for one or more all-zero groups, and an embedded IPv4 address allowed only as the last
// 32 bits ("::ffff:192.0.2.1"); a zone ("fe80::1%eth0") is not part of an address here, because Go's ParseIP
// takes no zone. A CIDR is an address, one "/", and a decimal prefix length with no leading zero, sign or
// space, at most 32 for IPv4 and 128 for IPv6; a bare address is not a CIDR.
//
// Families never mix: an IPv4 network contains no IPv6 address or network and the other way round, not even
// "::/0" against "1.2.3.4" or "0.0.0.0/0" against "::/80". Host bits may be set on either side and are masked
// off before comparing, so "10.1.2.3/24" is the network 10.1.2.0/24 for both questions. cidr_contains takes a
// CIDR first and a CIDR or a bare address second: the second is contained when its prefix is at least as long
// and its first bits, up to the first prefix's length, are the network's. cidr_intersects takes two CIDRs and
// answers whether they share any address, which is their first bits agreeing up to the shorter prefix.
//
// A malformed operand is eval_builtin_error in Go's words, "invalid CIDR address: <text>" for a CIDR operand
// and "invalid IP address: <text>" for the bare-address second operand of cidr_contains; whether that stops
// the query or leaves it undefined is the evaluator's strict switch. net.cidr_is_valid never errors on a
// string: it answers whether ParseCIDR would take it.

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

const HEX_GROUP = /^[0-9a-fA-F]{1,4}$/;
const DECIMAL = /^[0-9]+$/;

/** The four bytes of a dotted-decimal IPv4 address, or null when `text` is not one in Go's grammar. */
function ipv4Bytes(text) {
  const parts = text.split('.');
  if (parts.length !== 4) return null;
  const bytes = [];
  for (const part of parts) {
    if (!DECIMAL.test(part) || part.length > 3) return null;
    if (part.length > 1 && part[0] === '0') return null;
    const value = Number(part);
    if (value > 255) return null;
    bytes.push(value);
  }
  return bytes;
}

/** The hex groups of one side of an IPv6 "::", or null; the empty side has no groups. */
function hexGroups(side) {
  if (side === '') return [];
  const groups = side.split(':');
  return groups.every((group) => HEX_GROUP.test(group)) ? groups : null;
}

/** The sixteen bytes of an IPv6 address, or null when `text` is not one in Go's grammar. */
function ipv6Bytes(text) {
  let rest = text;
  if (rest.includes('.')) {
    // An embedded IPv4 address is only the last 32 bits: rewrite it as its two hex groups and parse on.
    const cut = rest.lastIndexOf(':');
    if (cut < 0) return null;
    const tail = ipv4Bytes(rest.slice(cut + 1));
    if (tail === null) return null;
    const hi = ((tail[0] << 8) | tail[1]).toString(16);
    const lo = ((tail[2] << 8) | tail[3]).toString(16);
    rest = `${rest.slice(0, cut)}:${hi}:${lo}`;
  }
  const halves = rest.split('::');
  if (halves.length > 2) return null;
  let groups;
  if (halves.length === 2) {
    const left = hexGroups(halves[0]);
    const right = hexGroups(halves[1]);
    if (left === null || right === null) return null;
    const missing = 8 - left.length - right.length;
    if (missing < 1) return null;
    groups = [...left, ...Array(missing).fill('0'), ...right];
  } else {
    groups = hexGroups(rest);
    if (groups === null || groups.length !== 8) return null;
  }
  const bytes = [];
  for (const group of groups) {
    const value = parseInt(group, 16);
    bytes.push(value >> 8, value & 0xff);
  }
  return bytes;
}

/**
 * parseIP(text): the address of the IP `text` ({bytes}, 4 bytes for IPv4 and 16 for IPv6), or null when Go's
 * net.ParseIP would refuse it.
 */
export function parseIP(text) {
  if (typeof text !== 'string') return null;
  const bytes = text.includes(':') ? ipv6Bytes(text) : ipv4Bytes(text);
  return bytes === null ? null : { bytes };
}

/**
 * parseCIDR(text): the {ip, bits} prefix of the CIDR `text`, or null when Go's net.ParseCIDR would refuse it.
 * `ip` is the address bytes as written (4 or 16, host bits still set) and `bits` the prefix length.
 */
export function parseCIDR(text) {
  if (typeof text !== 'string') return null;
  const cut = text.indexOf('/');
  if (cut < 0 || text.indexOf('/', cut + 1) >= 0) return null;
  const ip = parseIP(text.slice(0, cut));
  if (ip === null) return null;
  const mask = text.slice(cut + 1);
  if (!DECIMAL.test(mask) || mask.length > 3) return null;
  if (mask.length > 1 && mask[0] === '0') return null;
  const bits = Number(mask);
  if (bits > ip.bytes.length * 8) return null;
  return { ip: ip.bytes, bits };
}

/** Whether the first `bits` bits of two same-family addresses agree; host bits past `bits` are ignored. */
function prefixAgrees(a, b, bits) {
  const whole = Math.floor(bits / 8);
  for (let i = 0; i < whole; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  const rest = bits % 8;
  if (rest === 0) return true;
  const mask = (0xff << (8 - rest)) & 0xff;
  return (a[whole] & mask) === (b[whole] & mask);
}

/** The CIDR operand at `pos` of `name`, or Go's invalid-CIDR error naming the text as written. */
function cidrOperand(name, pos, args) {
  const text = operandOf(name, pos, args[pos - 1], 'string');
  const prefix = parseCIDR(text);
  if (prefix === null) throw builtinError(name, `invalid CIDR address: ${text}`);
  return prefix;
}

defineBuiltin('net.cidr_is_valid', {
  fn: (args) => parseCIDR(operandOf('net.cidr_is_valid', 1, args[0], 'string')) !== null,
});

defineBuiltin('net.cidr_contains', {
  fn: (args) => {
    const name = 'net.cidr_contains';
    const network = cidrOperand(name, 1, args);
    const text = operandOf(name, 2, args[1], 'string');
    if (text.includes('/')) {
      const subnet = parseCIDR(text);
      if (subnet === null) throw builtinError(name, `invalid CIDR address: ${text}`);
      if (subnet.ip.length !== network.ip.length || subnet.bits < network.bits) return false;
      return prefixAgrees(network.ip, subnet.ip, network.bits);
    }
    const address = parseIP(text);
    if (address === null) throw builtinError(name, `invalid IP address: ${text}`);
    if (address.bytes.length !== network.ip.length) return false;
    return prefixAgrees(network.ip, address.bytes, network.bits);
  },
});

defineBuiltin('net.cidr_intersects', {
  fn: (args) => {
    const name = 'net.cidr_intersects';
    const a = cidrOperand(name, 1, args);
    const b = cidrOperand(name, 2, args);
    if (a.ip.length !== b.ip.length) return false;
    return prefixAgrees(a.ip, b.ip, Math.min(a.bits, b.bits));
  },
});
