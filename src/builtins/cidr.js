// L082-cidr: net.cidr_is_valid, net.cidr_contains, net.cidr_intersects.
// Follows OPA v1.23.0's v1/topdown/cidr.go and Go's net.ParseIP / net.ParseCIDR:
// - parseIP(text): parses IPv4 (strict decimal octets, no leading zeros) or IPv6
//   (including '::' compression and trailing IPv4 form) to { bytes } (4 or 16).
// - parseCIDR(text): parses "<ip>/<prefixLen>" (strict decimal prefixLen, no
//   leading sign) and masks the network IP to { ip, bits }.
// - IPv4-mapped IPv6 addresses (::ffff:a.b.c.d) match IPv4 networks just as in
//   Go's (*net.IPNet).Contains.
// - Two plain IPv6 CIDRs compare prefixes directly so e.g. ::/80 contains itself.

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

const V4_PART_RE = /^(0|[1-9][0-9]*)$/;
const HEX_GROUP_RE = /^[0-9a-fA-F]{1,4}$/;
const PREFIX_RE = /^[0-9]+$/;

function parseIPv4Bytes(text) {
  const parts = text.split('.');
  if (parts.length !== 4) return null;
  const bytes = new Array(4);
  for (let i = 0; i < 4; i += 1) {
    const p = parts[i];
    if (!V4_PART_RE.test(p)) return null;
    const n = Number(p);
    if (n > 255) return null;
    bytes[i] = n;
  }
  return bytes;
}

function parseIPv6Groups(side) {
  if (side === '') return [];
  const parts = side.split(':');
  const groups = [];
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i];
    if (i === parts.length - 1 && part.includes('.')) {
      const v4 = parseIPv4Bytes(part);
      if (v4 === null) return null;
      groups.push((v4[0] << 8) | v4[1], (v4[2] << 8) | v4[3]);
    } else {
      if (!HEX_GROUP_RE.test(part)) return null;
      groups.push(parseInt(part, 16));
    }
  }
  return groups;
}

function parseIPv6Bytes(text) {
  if (text === '' || text.includes('%')) return null;
  const halves = text.split('::');
  if (halves.length > 2) return null;

  let groups;
  if (halves.length === 2) {
    const left = parseIPv6Groups(halves[0]);
    const right = parseIPv6Groups(halves[1]);
    if (left === null || right === null) return null;
    const missing = 8 - left.length - right.length;
    if (missing < 1) return null;
    groups = [...left, ...new Array(missing).fill(0), ...right];
  } else {
    groups = parseIPv6Groups(halves[0]);
    if (groups === null || groups.length !== 8) return null;
  }

  const bytes = new Array(16);
  for (let i = 0; i < 8; i += 1) {
    bytes[i * 2] = (groups[i] >> 8) & 0xff;
    bytes[i * 2 + 1] = groups[i] & 0xff;
  }
  return bytes;
}

function isIPv4Mapped(bytes) {
  if (bytes.length !== 16) return false;
  for (let i = 0; i < 10; i += 1) {
    if (bytes[i] !== 0) return false;
  }
  return bytes[10] === 0xff && bytes[11] === 0xff;
}

function to4(bytes) {
  if (bytes.length === 4) return bytes;
  if (isIPv4Mapped(bytes)) return bytes.slice(12, 16);
  return null;
}

function to16(bytes) {
  if (bytes.length === 16) return bytes;
  return [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0xff, 0xff, bytes[0], bytes[1], bytes[2], bytes[3]];
}

function bytesEqual(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function maskBytes(bytes, bits) {
  const out = new Array(bytes.length);
  for (let i = 0; i < bytes.length; i += 1) {
    const startBit = i * 8;
    const rem = bits - startBit;
    if (rem >= 8) out[i] = bytes[i];
    else if (rem <= 0) out[i] = 0;
    else out[i] = bytes[i] & (0xff << (8 - rem)) & 0xff;
  }
  return out;
}

function lastIPBytes(ipBytes, bits) {
  const totalBits = ipBytes.length * 8;
  if (bits === totalBits) return ipBytes.slice();
  const out = new Array(ipBytes.length);
  for (let i = 0; i < ipBytes.length; i += 1) {
    const rem = bits - i * 8;
    if (rem >= 8) out[i] = ipBytes[i];
    else if (rem <= 0) out[i] = 0xff;
    else {
      const hostMask = (1 << (8 - rem)) - 1;
      out[i] = (ipBytes[i] | hostMask) & 0xff;
    }
  }
  return out;
}

// parseIP(text): returns { bytes } (4 for IPv4, 16 for IPv6), or null.
export function parseIP(text) {
  if (typeof text !== 'string') return null;
  if (text.includes(':')) {
    const bytes = parseIPv6Bytes(text);
    return bytes === null ? null : { bytes };
  }
  const bytes = parseIPv4Bytes(text);
  return bytes === null ? null : { bytes };
}

// parseCIDR(text): returns { ip: { bytes }, bits }, or null.
export function parseCIDR(text) {
  if (typeof text !== 'string') return null;
  const slash = text.indexOf('/');
  if (slash < 0) return null;
  const addr = text.slice(0, slash);
  const prefixText = text.slice(slash + 1);
  if (!PREFIX_RE.test(prefixText)) return null;
  const parsed = parseIP(addr);
  if (parsed === null) return null;
  const maxBits = parsed.bytes.length * 8;
  const bits = Number(prefixText);
  if (!Number.isSafeInteger(bits) || bits > maxBits) return null;
  return { ip: { bytes: maskBytes(parsed.bytes, bits) }, bits };
}

function isPlainIPv6Net(net) {
  return net.ip.bytes.length === 16 && to4(net.ip.bytes) === null;
}

function netContainsBytes(net, rawBytes) {
  const netBytes = net.ip.bytes;
  if (netBytes.length === 4) {
    const v4 = to4(rawBytes);
    return v4 !== null && bytesEqual(maskBytes(v4, net.bits), netBytes);
  }
  const v4 = to4(rawBytes);
  if (v4 !== null) {
    const netV4 = to4(netBytes);
    if (netV4 !== null && net.bits >= 96) {
      return bytesEqual(maskBytes(v4, net.bits - 96), netV4);
    }
    return false;
  }
  const ip16 = to16(rawBytes);
  return bytesEqual(maskBytes(ip16, net.bits), netBytes);
}

function netContainsNet(a, b) {
  if (isPlainIPv6Net(a) && isPlainIPv6Net(b)) {
    return a.bits <= b.bits && bytesEqual(maskBytes(b.ip.bytes, a.bits), a.ip.bytes);
  }
  if (!netContainsBytes(a, b.ip.bytes)) return false;
  const last = lastIPBytes(b.ip.bytes, b.bits);
  return netContainsBytes(a, last);
}

function mustParseCIDR(name, value) {
  operandOf(name, 1, value, 'string');
  const net = parseCIDR(value);
  if (net === null) throw builtinError(name, `invalid CIDR address: ${value}`);
  return net;
}

function netCIDRIsValid([value]) {
  operandOf('net.cidr_is_valid', 1, value, 'string');
  return parseCIDR(value) !== null;
}

function netCIDRContains([a, b]) {
  const netA = mustParseCIDR('net.cidr_contains', a);
  operandOf('net.cidr_contains', 1, b, 'string');
  const ipB = parseIP(b);
  if (ipB !== null) return netContainsBytes(netA, ipB.bytes);
  const netB = parseCIDR(b);
  if (netB === null) {
    throw builtinError(
      'net.cidr_contains',
      `not a valid textual representation of an IP address or CIDR: ${b}`,
    );
  }
  return netContainsNet(netA, netB);
}

function netCIDRIntersects([a, b]) {
  const netA = mustParseCIDR('net.cidr_intersects', a);
  const netB = mustParseCIDR('net.cidr_intersects', b);
  return netContainsBytes(netA, netB.ip.bytes) || netContainsBytes(netB, netA.ip.bytes);
}

defineBuiltin('net.cidr_is_valid', { fn: netCIDRIsValid });
defineBuiltin('net.cidr_contains', { fn: netCIDRContains });
defineBuiltin('net.cidr_intersects', { fn: netCIDRIntersects });
