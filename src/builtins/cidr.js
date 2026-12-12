// L082-cidr: net.cidr_is_valid, net.cidr_contains, net.cidr_intersects. Go's net.ParseIP and
// net.ParseCIDR: strict dotted quads (no leading zeros), IPv6 with one "::" and an optional embedded
// quad, no zone. An IPv4-mapped IPv6 address is an IPv4 address (a mapped prefix of at least 96 bits
// likewise), so the two families never contain or intersect each other.

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

function parseIPv4(text) {
  const parts = text.split('.');
  if (parts.length !== 4) return null;
  const bytes = [];
  for (const part of parts) {
    if (!/^(?:0|[1-9][0-9]{0,2})$/.test(part) || Number(part) > 255) return null;
    bytes.push(Number(part));
  }
  return bytes;
}

// The 16 bytes of an IPv6 text (without any embedded quad, already substituted), or null.
function parseIPv6Groups(text) {
  const halves = text.split('::');
  if (halves.length > 2) return null;
  const read = (side) => {
    if (side === '') return [];
    const groups = side.split(':');
    const out = [];
    for (const g of groups) {
      if (!/^[0-9A-Fa-f]{1,4}$/.test(g)) return null;
      out.push(parseInt(g, 16));
    }
    return out;
  };
  const left = read(halves[0]);
  if (left === null) return null;
  let groups;
  if (halves.length === 1) {
    if (left.length !== 8) return null;
    groups = left;
  } else {
    const right = read(halves[1]);
    if (right === null || left.length + right.length > 7) return null;
    groups = [...left, ...Array(8 - left.length - right.length).fill(0), ...right];
  }
  const bytes = [];
  for (const g of groups) bytes.push(g >> 8, g & 255);
  return bytes;
}

function bytesValue(bytes) {
  let value = 0n;
  for (const b of bytes) value = value * 256n + BigInt(b);
  return value;
}

const isMapped = (bytes) => bytes.length === 16
  && bytes.slice(0, 10).every((b) => b === 0) && bytes[10] === 255 && bytes[11] === 255;

/** parseIP(text): {bytes, version, value} of the IP `text` (mapped IPv6 unmapped to IPv4), or null. */
export function parseIP(text) {
  if (typeof text !== 'string' || text === '') return null;
  if (!text.includes(':')) {
    const bytes = parseIPv4(text);
    return bytes === null ? null : { bytes, version: 4, value: bytesValue(bytes) };
  }
  let body = text;
  if (text.includes('.')) {
    const cut = text.lastIndexOf(':');
    const quad = parseIPv4(text.slice(cut + 1));
    if (quad === null) return null;
    const hi = ((quad[0] << 8) | quad[1]).toString(16);
    const lo = ((quad[2] << 8) | quad[3]).toString(16);
    body = `${text.slice(0, cut + 1)}${hi}:${lo}`;
  }
  const bytes = parseIPv6Groups(body);
  if (bytes === null) return null;
  if (isMapped(bytes)) {
    const v4 = bytes.slice(12);
    return { bytes: v4, version: 4, value: bytesValue(v4), mapped: true };
  }
  return { bytes, version: 6, value: bytesValue(bytes) };
}

/**
 * parseCIDR(text): {ip, bits, version, value, host} of the prefix `text`, or null. `ip` is the masked
 * network address's bytes, `value` its integer, `host` the address as written.
 */
export function parseCIDR(text) {
  if (typeof text !== 'string') return null;
  const cut = text.lastIndexOf('/');
  if (cut < 0) return null;
  const maskText = text.slice(cut + 1);
  if (!/^[0-9]+$/.test(maskText)) return null;
  let bits = Number(maskText);
  const addr = text.slice(0, cut);
  // A mapped prefix under 96 bits stays IPv6, so the address is read without unmapping there.
  const ip = parseIP(addr);
  if (ip === null) return null;
  let { bytes, version, value } = ip;
  if (ip.mapped && bits < 96) {
    bytes = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 255, 255, ...bytes];
    version = 6;
    value = bytesValue(bytes);
  } else if (ip.mapped) {
    bits -= 96;
  }
  const width = version === 4 ? 32 : 128;
  if (bits > width) return null;
  const hostBits = BigInt(width - bits);
  const masked = hostBits === 0n ? value : (value >> hostBits) << hostBits;
  const ipBytes = [];
  for (let i = width / 8 - 1; i >= 0; i--) ipBytes.push(Number((masked >> BigInt(i * 8)) & 255n));
  return { ip: ipBytes, bits, version, value: masked, host: value, width };
}

/** The Go text of the address `value` (a bigint) of family `version` (4 or 6). */
export function formatIP(value, version) {
  if (version === 4) {
    return [24, 16, 8, 0].map((s) => Number((value >> BigInt(s)) & 255n)).join('.');
  }
  const groups = [];
  for (let i = 7; i >= 0; i--) groups.push(Number((value >> BigInt(i * 16)) & 65535n));
  let best = -1;
  let bestLen = 0;
  let cur = -1;
  let curLen = 0;
  groups.forEach((g, i) => {
    if (g === 0) {
      if (cur < 0) { cur = i; curLen = 1; } else curLen++;
      if (curLen > bestLen) { best = cur; bestLen = curLen; }
    } else cur = -1;
  });
  const hex = groups.map((g) => g.toString(16));
  if (bestLen < 2) return hex.join(':');
  return `${hex.slice(0, best).join(':')}::${hex.slice(best + bestLen).join(':')}`;
}

/** Whether prefix `a` contains the address or prefix `b` ({value, version, bits?}); families must match. */
export function prefixContains(a, b) {
  if (a.version !== b.version) return false;
  const bBits = b.bits ?? a.width;
  if (bBits < a.bits) return false;
  const shift = BigInt(a.width - a.bits);
  if (shift === 0n) return a.value === b.value;
  return (a.value >> shift) === (b.value >> shift);
}

/** Whether prefixes `a` and `b` overlap; families must match. */
export function prefixIntersects(a, b) {
  if (a.version !== b.version) return false;
  const aEnd = a.value + (1n << BigInt(a.width - a.bits)) - 1n;
  const bEnd = b.value + (1n << BigInt(b.width - b.bits)) - 1n;
  return a.value <= bEnd && b.value <= aEnd;
}

function cidrOperand(name, text, pos) {
  operandOf(name, pos, text, 'string');
  const parsed = parseCIDR(text);
  if (parsed === null) throw builtinError(name, `invalid CIDR address: ${text}`);
  return parsed;
}

/** The second operand of a contains: a prefix when it has a slash, else a bare address. */
export function containsTarget(name, text, pos) {
  operandOf(name, pos, text, 'string');
  if (text.includes('/')) return cidrOperand(name, text, pos);
  const ip = parseIP(text);
  if (ip === null) throw builtinError(name, `invalid IP address: ${text}`);
  return { ...ip, width: ip.version === 4 ? 32 : 128 };
}

defineBuiltin('net.cidr_is_valid', {
  fn: ([text]) => {
    operandOf('net.cidr_is_valid', 1, text, 'string');
    return parseCIDR(text) !== null;
  },
});
defineBuiltin('net.cidr_contains', {
  fn: ([a, b]) => prefixContains(
    cidrOperand('net.cidr_contains', a, 1),
    containsTarget('net.cidr_contains', b, 2),
  ),
});
defineBuiltin('net.cidr_intersects', {
  fn: ([a, b]) => prefixIntersects(
    cidrOperand('net.cidr_intersects', a, 1),
    cidrOperand('net.cidr_intersects', b, 2),
  ),
});
