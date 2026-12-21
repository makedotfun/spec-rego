// L082-cidr: net.cidr_is_valid, net.cidr_contains, net.cidr_intersects (Go's net.ParseCIDR and ParseIP). Its row is
// in DESIGN.md "Leaves".
//
// OPA's cidr builtins (v1/topdown/cidr.go) parse with Go's net.ParseCIDR / net.ParseIP, which read an address the
// way netip.ParseAddr does and reject a zone. A parsed IPv4 network is four bytes with a four-byte mask; an IPv6
// network (an IPv4-mapped one included) is sixteen of each, its address already masked. Containment is Go's
// (*net.IPNet).Contains, which reads an IPv4-mapped address as four bytes, with OPA's own prefix comparison when
// both networks are plain IPv6 (a mapped last address would otherwise never match). The operand checks keep OPA's
// own positions: its helper reads every operand as operand 1, so a wrong type in either place says so.

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

const V4_IN_V6 = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0xff, 0xff];

/** The four bytes of a dotted-decimal IPv4 text, or null: no leading zeros, no field over 255 (netip). */
function ipv4Bytes(text) {
  const fields = text.split('.');
  if (fields.length !== 4) return null;
  const bytes = [];
  for (const field of fields) {
    if (!/^[0-9]+$/.test(field) || (field.length > 1 && field[0] === '0')) return null;
    const value = Number(field);
    if (value > 255) return null;
    bytes.push(value);
  }
  return bytes;
}

/** One side of an IPv6 text as 16-bit groups; a trailing dotted quad counts as two. Null when malformed. */
function ipv6Groups(text, last) {
  if (text === '') return [];
  const groups = [];
  const parts = text.split(':');
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (part.includes('.')) {
      const quad = last && i === parts.length - 1 ? ipv4Bytes(part) : null;
      if (quad === null) return null;
      groups.push((quad[0] << 8) | quad[1], (quad[2] << 8) | quad[3]);
    } else if (/^[0-9a-fA-F]{1,4}$/.test(part)) {
      groups.push(parseInt(part, 16));
    } else {
      return null;
    }
  }
  return groups;
}

/** The sixteen bytes of an IPv6 text (no zone: Go's ParseIP and ParseCIDR refuse one), or null. */
function ipv6Bytes(text) {
  if (text.includes('%') || text.includes(':::')) return null;
  const halves = text.split('::');
  if (halves.length > 2) return null;
  const left = ipv6Groups(halves[0], halves.length === 1);
  const right = halves.length === 2 ? ipv6Groups(halves[1], true) : [];
  if (left === null || right === null) return null;
  const groups = [...left, ...right];
  if (halves.length === 1 ? groups.length !== 8 : groups.length >= 8) return null;
  const zeros = Array.from({ length: 8 - groups.length }, () => 0);
  return [...left, ...zeros, ...right].flatMap((g) => [g >> 8, g & 0xff]);
}

/**
 * An address as Go's netip.ParseAddr reads it, then ParseIP's refusal of a zone: {bytes, is4} with bytes the
 * sixteen-byte form (an IPv4 address mapped), is4 whether the text was dotted decimal. Null when malformed.
 */
function parseAddr(text) {
  for (const c of text) {
    if (c === '.') {
      const quad = ipv4Bytes(text);
      return quad === null ? null : { bytes: [...V4_IN_V6, ...quad], is4: true };
    }
    if (c === ':') {
      const bytes = ipv6Bytes(text);
      return bytes === null ? null : { bytes, is4: false };
    }
    if (c === '%') return null;
  }
  return null;
}

/** The mask of `ones` leading one bits over `total` bits, as bytes. */
function maskBytes(ones, total) {
  return Array.from({ length: total / 8 }, (_, i) => {
    const bits = Math.min(8, Math.max(0, ones - i * 8));
    return bits === 0 ? 0 : (0xff << (8 - bits)) & 0xff;
  });
}

/**
 * parseCIDR(text): the {ip, bits} prefix of the CIDR `text`, or null. ip is the masked network address in Go's
 * IPNet form (four bytes for an IPv4 network, sixteen for IPv6), bits the prefix length; mask, ones and totalBits
 * ride along for the leaves below. The mask text is Go's dtoi: decimal digits, leading zeros allowed.
 */
export function parseCIDR(text) {
  if (typeof text !== 'string') return null;
  const slash = text.indexOf('/');
  if (slash < 0) return null;
  const addr = parseAddr(text.slice(0, slash));
  const maskText = text.slice(slash + 1);
  if (addr === null || !/^[0-9]+$/.test(maskText)) return null;
  const totalBits = addr.is4 ? 32 : 128;
  const ones = Number(maskText);
  if (ones > totalBits) return null;
  const mask = maskBytes(ones, totalBits);
  const source = addr.is4 ? addr.bytes.slice(12) : addr.bytes;
  const ip = source.map((b, i) => b & mask[i]);
  return { ip: Uint8Array.from(ip), bits: ones, mask: Uint8Array.from(mask), ones, totalBits };
}

/** parseIP(text): the address of the IP `text` ({bytes}, the sixteen-byte form Go's ParseIP returns), or null. */
export function parseIP(text) {
  if (typeof text !== 'string') return null;
  const addr = parseAddr(text);
  return addr === null ? null : { bytes: Uint8Array.from(addr.bytes) };
}

/** The four bytes of an IPv4 or IPv4-mapped address, or null (Go's IP.To4). */
function to4(bytes) {
  if (bytes.length === 4) return bytes;
  const mapped = bytes.length === 16 && V4_IN_V6.every((b, i) => bytes[i] === b);
  return mapped ? bytes.slice(12) : null;
}

/** Go's networkNumberAndMask: the network number and mask Contains compares, either null when they do not fit. */
function numberAndMask(net) {
  const ip = [...net.ip];
  const mask = [...net.mask];
  const four = to4(ip);
  const nn = four ?? ip;
  if (four === null && ip.length !== 16) return [null, null];
  if (mask.length === 4) return nn.length === 4 ? [nn, mask] : [null, null];
  if (mask.length === 16) return [nn, nn.length === 4 ? mask.slice(12) : mask];
  return [null, null];
}

/** Go's (*net.IPNet).Contains: an IPv4-mapped address is read as four bytes, lengths must then agree. */
function netContains(net, bytes) {
  const [nn, mask] = numberAndMask(net);
  const ip = to4(bytes) ?? bytes;
  if (nn === null || ip.length !== nn.length) return false;
  return nn.every((b, i) => (b & mask[i]) === (ip[i] & mask[i]));
}

/** Whether a network is plain IPv6: sixteen-byte address and mask, not IPv4-mapped (OPA's isPlainIPv6Net). */
function isPlainIPv6Net(net) {
  return net.ip.length === 16 && net.mask.length === 16 && to4([...net.ip]) === null;
}

/** The last address of a network, in its own byte length (OPA's getLastIP). */
function lastIP(net) {
  const ip = [...net.ip];
  if (net.ones === net.totalBits) return ip;
  return ip.map((b, i) => b | (~net.mask[i] & 0xff));
}

/** A network operand, OPA's getNetFromOperand: a string (read as operand 1), then ParseCIDR or its refusal. */
function netOperand(name, value) {
  const text = operandOf(name, 1, value, 'string');
  const net = parseCIDR(text);
  if (net === null) throw builtinError(name, `invalid CIDR address: ${text}`);
  return net;
}

function cidrContains([a, b]) {
  const name = 'net.cidr_contains';
  const netA = netOperand(name, a);
  const text = operandOf(name, 1, b, 'string');
  const ip = parseIP(text);
  if (ip !== null) return netContains(netA, [...ip.bytes]);
  const netB = parseCIDR(text);
  if (netB === null) {
    throw builtinError(name, `not a valid textual representation of an IP address or CIDR: ${text}`);
  }
  if (isPlainIPv6Net(netA) && isPlainIPv6Net(netB)) {
    const masked = [...netB.ip].map((byte, i) => byte & netA.mask[i]);
    return netA.ones <= netB.ones && masked.every((byte, i) => byte === netA.ip[i]);
  }
  return netContains(netA, [...netB.ip]) && netContains(netA, lastIP(netB));
}

function cidrIntersects([a, b]) {
  const name = 'net.cidr_intersects';
  const netA = netOperand(name, a);
  const netB = netOperand(name, b);
  return netContains(netA, [...netB.ip]) || netContains(netB, [...netA.ip]);
}

defineBuiltin('net.cidr_is_valid', { fn: ([a]) => typeof a === 'string' && parseCIDR(a) !== null });
defineBuiltin('net.cidr_contains', { fn: cidrContains });
defineBuiltin('net.cidr_intersects', { fn: cidrIntersects });
