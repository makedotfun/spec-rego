// L082-cidr: net.cidr_is_valid, net.cidr_contains, net.cidr_intersects (Go's
// net.ParseCIDR and ParseIP). Its row is in DESIGN.md "Leaves".
//
// OPA v1.23.0 topdown/cidr.go over Go's netip parsing. An address is dotted decimal
// (four fields, no leading zero, each at most 255) or IPv6 hex groups with at most one
// "::", which must stand for at least one group, an embedded dotted quad allowed as the
// final two groups; a zone ("%eth0") is refused. A CIDR is an address, "/", and a
// decimal prefix length (leading zeros allowed) within the address's bit length, 32 or
// 128; the network address is the address masked to that length, four bytes for IPv4
// text and sixteen for IPv6 text, an IPv4-mapped IPv6 network keeping sixteen.
// cidr_is_valid never throws. The others throw eval_builtin_error
// `invalid CIDR address: <text>` for a bad CIDR operand and, in cidr_contains, `not a
// valid textual representation of an IP address or CIDR: <text>` for a second operand
// that is neither; a non-string operand is eval_type_error at operand 1 whichever side
// it is on, as OPA reads both through the same helper.
//
// Containment is Go's IPNet.Contains with its family conversions: an IPv4-mapped
// address or network collapses to four bytes, so a plain IPv6 network contains no
// mapped address and "::/0" contains no mapped network, while an IPv4 network contains
// mapped ones. cidr_contains of a network in a network checks both ends, except that
// two plain IPv6 networks compare by prefix (the last address of "::/80" is mapped, and
// would otherwise fall out). cidr_intersects asks whether either network contains the
// other's network address, with no prefix exception.
//
// parseCIDR(text) is {ip, bits} or null: ip the masked network address as a Uint8Array,
// four or sixteen bytes as the text's family, bits the prefix length. parseIP(text) is
// {bytes} or null: the address as a Uint8Array, four bytes for dotted-decimal text and
// sixteen for IPv6 text, so the family the text named survives.

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { typeName } from '../core/value.js';

function parseIPv4(text) {
  const fields = text.split('.');
  if (fields.length !== 4) return null;
  const bytes = [];
  for (const field of fields) {
    if (!/^(0|[1-9][0-9]*)$/.test(field)) return null;
    const value = Number(field);
    if (value > 255) return null;
    bytes.push(value);
  }
  return bytes;
}

function parseIPv6(text) {
  if (text.includes('%')) return null; // a zone, which ParseIP and ParseCIDR refuse
  let rest = text;
  let ellipsis = -1; // group index the "::" stands at
  const groups = [];
  if (rest.startsWith('::')) {
    ellipsis = 0;
    rest = rest.slice(2);
    if (rest === '') return new Array(16).fill(0);
  }
  while (rest !== '') {
    if (groups.length >= 8) return null;
    const colon = rest.indexOf(':');
    const field = colon < 0 ? rest : rest.slice(0, colon);
    if (field.includes('.')) {
      // An embedded dotted quad replaces the final two groups.
      if (colon >= 0 || groups.length > 6 || (ellipsis < 0 && groups.length !== 6)) return null;
      const quad = parseIPv4(field);
      if (quad === null) return null;
      groups.push((quad[0] << 8) | quad[1], (quad[2] << 8) | quad[3]);
      rest = '';
      break;
    }
    if (!/^[0-9A-Fa-f]{1,4}$/.test(field)) return null;
    groups.push(parseInt(field, 16));
    if (colon < 0) {
      rest = '';
      break;
    }
    rest = rest.slice(colon + 1);
    if (rest === '') return null; // a trailing single colon
    if (rest.startsWith(':')) {
      if (ellipsis >= 0) return null;
      ellipsis = groups.length;
      rest = rest.slice(1);
    }
  }
  if (ellipsis < 0 && groups.length !== 8) return null;
  if (ellipsis >= 0 && groups.length >= 8) return null; // "::" stands for a group at least
  const full = ellipsis < 0 ? groups
    : [...groups.slice(0, ellipsis),
      ...new Array(8 - groups.length).fill(0), ...groups.slice(ellipsis)];
  const bytes = [];
  for (const group of full) bytes.push(group >> 8, group & 0xff);
  return bytes;
}

// The address `text` names as {bytes, is4}, or null: Go's netip.ParseAddr dispatch on
// whichever of "." and ":" comes first, a zone refused.
function parseAddress(text) {
  for (const ch of text) {
    if (ch === '.') {
      const bytes = parseIPv4(text);
      return bytes === null ? null : { bytes, is4: true };
    }
    if (ch === ':') {
      const bytes = parseIPv6(text);
      return bytes === null ? null : { bytes, is4: false };
    }
    if (ch === '%') return null;
  }
  return null;
}

function maskBytes(ones, length) {
  const mask = [];
  for (let i = 0; i < length; i += 1) {
    const bits = Math.min(8, Math.max(0, ones - i * 8));
    mask.push(bits === 0 ? 0 : (0xff << (8 - bits)) & 0xff);
  }
  return mask;
}

// The network `text` names as {ip, mask, bits}, ip already masked, or null.
function parseNetwork(text) {
  const slash = text.indexOf('/');
  if (slash < 0) return null;
  const addr = parseAddress(text.slice(0, slash));
  const maskText = text.slice(slash + 1);
  if (addr === null || !/^[0-9]+$/.test(maskText)) return null;
  const bits = Number(maskText);
  if (bits > (addr.is4 ? 32 : 128)) return null;
  const mask = maskBytes(bits, addr.bytes.length);
  return { ip: addr.bytes.map((b, i) => b & mask[i]), mask, bits };
}

// Go's IP.To4: the four bytes of a four-byte or IPv4-mapped address, else null.
function to4(bytes) {
  if (bytes.length === 4) return bytes;
  const mapped = bytes.slice(0, 10).every((b) => b === 0) && bytes[10] === 0xff && bytes[11] === 0xff;
  return mapped ? bytes.slice(12) : null;
}

// Go's (*IPNet).Contains, family conversions included.
function contains(net, ip) {
  let nn = to4(net.ip);
  let mask = net.mask;
  if (nn === null) nn = net.ip;
  else if (mask.length === 16) mask = mask.slice(12);
  const addr = to4(ip) ?? ip;
  if (addr.length !== nn.length) return false;
  return nn.every((b, i) => (b & mask[i]) === (addr[i] & mask[i]));
}

const isPlainIPv6 = (net) => net.ip.length === 16 && to4(net.ip) === null;

function lastIP(net) {
  return net.ip.map((b, i) => b | (~net.mask[i] & 0xff));
}

function networkOperand(name, value) {
  const text = operandOf(name, 1, value, 'string');
  const net = parseNetwork(text);
  if (net === null) throw builtinError(name, `invalid CIDR address: ${text}`);
  return net;
}

defineBuiltin('net.cidr_is_valid', {
  fn: ([v]) => typeName(v) === 'string' && parseNetwork(v) !== null,
});

defineBuiltin('net.cidr_contains', {
  fn: ([a, b]) => {
    const name = 'net.cidr_contains';
    const netA = networkOperand(name, a);
    const text = operandOf(name, 1, b, 'string');
    const addr = parseAddress(text);
    if (addr !== null) {
      return contains(netA, addr.is4 ? [...new Array(10).fill(0), 0xff, 0xff, ...addr.bytes]
        : addr.bytes);
    }
    const netB = parseNetwork(text);
    if (netB === null) {
      throw builtinError(name, `not a valid textual representation of an IP address or CIDR: ${text}`);
    }
    if (isPlainIPv6(netA) && isPlainIPv6(netB)) {
      const masked = netB.ip.map((byte, i) => byte & netA.mask[i]);
      return netA.bits <= netB.bits && masked.every((byte, i) => byte === netA.ip[i]);
    }
    return contains(netA, netB.ip) && contains(netA, lastIP(netB));
  },
});

defineBuiltin('net.cidr_intersects', {
  fn: ([a, b]) => {
    const netA = networkOperand('net.cidr_intersects', a);
    const netB = networkOperand('net.cidr_intersects', b);
    return contains(netA, netB.ip) || contains(netB, netA.ip);
  },
});

export function parseCIDR(text) {
  const net = typeof text === 'string' ? parseNetwork(text) : null;
  return net === null ? null : { ip: new Uint8Array(net.ip), bits: net.bits };
}

export function parseIP(text) {
  const addr = typeof text === 'string' ? parseAddress(text) : null;
  return addr === null ? null : { bytes: new Uint8Array(addr.bytes) };
}
