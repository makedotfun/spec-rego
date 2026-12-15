// L082-cidr: net.cidr_is_valid, net.cidr_contains, net.cidr_intersects (Go's net.ParseCIDR and ParseIP).
// Implements Go 1.17+ net.ParseIP / net.ParseCIDR semantics and OPA v1.23.0 CIDR builtins.

import { CODES, regoError } from '../core/errors.js';
import { defineBuiltin } from '../core/registry.js';

const OCTET_RE = /^(?:0|[1-9][0-9]{0,2})$/;
const HEX16_RE = /^[0-9a-fA-F]{1,4}$/;
const MASK_RE = /^[0-9]{1,3}$/;

function parseIPv4Bytes(text) {
  const parts = text.split('.');
  if (parts.length !== 4) return null;
  const bytes = new Uint8Array(4);
  for (let i = 0; i < 4; i++) {
    const p = parts[i];
    if (!OCTET_RE.test(p)) return null;
    const v = Number(p);
    if (v > 255) return null;
    bytes[i] = v;
  }
  return bytes;
}

function parseHexGroups(segment, allowV4Tail) {
  if (segment === '') return [];
  const parts = segment.split(':');
  const words = [];
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (allowV4Tail && i === parts.length - 1 && p.includes('.')) {
      const v4 = parseIPv4Bytes(p);
      if (v4 === null) return null;
      words.push((v4[0] << 8) | v4[1], (v4[2] << 8) | v4[3]);
      continue;
    }
    if (!HEX16_RE.test(p)) return null;
    words.push(parseInt(p, 16));
  }
  return words;
}

function parseIPv6Bytes(text) {
  if (text.includes('%')) return null;
  const halves = text.split('::');
  if (halves.length > 2) return null;
  const hasEllipsis = halves.length === 2;
  const left = parseHexGroups(halves[0], !hasEllipsis);
  if (left === null) return null;
  const right = hasEllipsis ? parseHexGroups(halves[1], true) : [];
  if (right === null) return null;
  const total = left.length + right.length;
  if (hasEllipsis ? total >= 8 : total !== 8) return null;
  const bytes = new Uint8Array(16);
  const gap = 8 - total;
  for (let i = 0; i < left.length; i++) {
    bytes[i * 2] = left[i] >> 8;
    bytes[i * 2 + 1] = left[i] & 0xff;
  }
  const offset = (left.length + gap) * 2;
  for (let i = 0; i < right.length; i++) {
    bytes[offset + i * 2] = right[i] >> 8;
    bytes[offset + i * 2 + 1] = right[i] & 0xff;
  }
  return bytes;
}

/** parseIP(text): the address of the IP `text` ({bytes}), or null. */
export function parseIP(text) {
  if (typeof text !== 'string' || text.length === 0) return null;
  if (text.includes(':')) {
    const bytes = parseIPv6Bytes(text);
    return bytes === null ? null : { bytes };
  }
  if (text.includes('.')) {
    const bytes = parseIPv4Bytes(text);
    return bytes === null ? null : { bytes };
  }
  return null;
}

function maskBytes(src, bits) {
  const out = new Uint8Array(src.length);
  const full = bits >> 3;
  const rem = bits & 7;
  for (let i = 0; i < full; i++) out[i] = src[i];
  if (rem > 0 && full < src.length) {
    out[full] = src[full] & (0xff << (8 - rem));
  }
  return out;
}

/** parseCIDR(text): the {ip, bits} prefix of the CIDR `text`, or null. */
export function parseCIDR(text) {
  if (typeof text !== 'string') return null;
  const slash = text.indexOf('/');
  if (slash <= 0 || text.indexOf('/', slash + 1) !== -1) return null;
  const ipPart = text.slice(0, slash);
  const maskPart = text.slice(slash + 1);
  if (!MASK_RE.test(maskPart)) return null;
  const parsed = parseIP(ipPart);
  if (parsed === null) return null;
  const bits = Number(maskPart);
  const maxBits = parsed.bytes.length * 8;
  if (bits > maxBits) return null;
  return { ip: maskBytes(parsed.bytes, bits), bits };
}

function prefixEqual(a, b, bits) {
  const full = bits >> 3;
  for (let i = 0; i < full; i++) {
    if (a[i] !== b[i]) return false;
  }
  const rem = bits & 7;
  if (rem === 0) return true;
  const mask = (0xff << (8 - rem)) & 0xff;
  return (a[full] & mask) === (b[full] & mask);
}

function requireCIDR(builtinName, text) {
  const cidr = parseCIDR(text);
  if (cidr === null) {
    throw regoError(CODES.evalBuiltin, `${builtinName}: invalid CIDR address: ${text}`);
  }
  return cidr;
}

function cidrIsValid([a]) {
  if (typeof a !== 'string') return undefined;
  return parseCIDR(a) !== null;
}

function cidrContains([a, b]) {
  if (typeof a !== 'string' || typeof b !== 'string') return undefined;
  const netA = requireCIDR('net.cidr_contains', a);
  if (b.includes('/')) {
    const netB = requireCIDR('net.cidr_contains', b);
    if (netA.ip.length !== netB.ip.length) return false;
    return netA.bits <= netB.bits && prefixEqual(netA.ip, netB.ip, netA.bits);
  }
  const ipB = parseIP(b);
  if (ipB === null) {
    throw regoError(CODES.evalBuiltin, `net.cidr_contains: not a valid textual representation of an IP address: ${b}`);
  }
  if (netA.ip.length !== ipB.bytes.length) return false;
  return prefixEqual(netA.ip, ipB.bytes, netA.bits);
}

function cidrIntersects([a, b]) {
  if (typeof a !== 'string' || typeof b !== 'string') return undefined;
  const netA = requireCIDR('net.cidr_intersects', a);
  const netB = requireCIDR('net.cidr_intersects', b);
  if (netA.ip.length !== netB.ip.length) return false;
  const minBits = netA.bits < netB.bits ? netA.bits : netB.bits;
  return prefixEqual(netA.ip, netB.ip, minBits);
}

defineBuiltin('net.cidr_is_valid', { fn: cidrIsValid });
defineBuiltin('net.cidr_contains', { fn: cidrContains });
defineBuiltin('net.cidr_intersects', { fn: cidrIntersects });
