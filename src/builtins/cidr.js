// Behavior checked against Open Policy Agent v1.23.0.
// OPA copyright The OPA Authors, Apache-2.0. See NOTICE.md.
// L082. Parse the address in its original width before masking it. An
// IPv4-mapped IPv6 address may lose its mapping when the prefix is short.
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

function dotted(s) {
  const parts = s.split('.');
  if (parts.length !== 4) return null;
  const bytes = [];
  for (const part of parts) {
    if (!/^(?:0|[1-9][0-9]{0,2})$/.test(part) || Number(part) > 255) return null;
    bytes.push(Number(part));
  }
  return bytes;
}

// The dotted form takes exactly the last two words, even next to "::".
function words(s, allowDotted) {
  if (!s) return [];
  const parts = s.split(':');
  const bytes = [];
  for (const [index, part] of parts.entries()) {
    if (allowDotted && index === parts.length - 1 && part.includes('.')) {
      const tail = dotted(part);
      if (!tail) return null;
      bytes.push(...tail);
    } else {
      if (!/^[a-fA-F0-9]{1,4}$/.test(part)) return null;
      const word = Number.parseInt(part, 16);
      bytes.push(word >>> 8, word & 255);
    }
  }
  return bytes;
}

function address(s) {
  if (typeof s !== 'string' || !s.length || s.length > 45) return null;
  if (!s.includes(':')) return dotted(s);
  const halves = s.split('::');
  if (halves.length > 2) return null;
  const left = words(halves[0], halves.length === 1);
  if (!left) return null;
  if (halves.length === 1) return left.length === 16 ? left : null;
  const right = words(halves[1], true);
  if (!right || left.length + right.length >= 16) return null;
  return left.concat(Array(16 - left.length - right.length).fill(0), right);
}

function mapped(bytes) {
  return bytes.length === 16 && bytes[10] === 255 && bytes[11] === 255 &&
    bytes.slice(0, 10).every((byte) => byte === 0);
}

export function parseIP(text) {
  const bytes = address(text);
  return bytes && { bytes: mapped(bytes) ? bytes.slice(12) : bytes };
}

function mask(bits) {
  if (bits >= 8) return 255;
  if (bits <= 0) return 0;
  return (255 << (8 - bits)) & 255;
}

export function parseCIDR(text) {
  if (typeof text !== 'string') return null;
  const split = text.indexOf('/');
  if (split <= 0) return null;
  const width = text.slice(split + 1);
  if (!/^[0-9]+$/.test(width)) return null;
  const raw = address(text.slice(0, split));
  const bits = Number(width);
  if (!raw || bits > raw.length * 8) return null;
  const bytes = raw.map((byte, i) => byte & mask(bits - 8 * i));
  if (mapped(bytes)) return { ip: { bytes: bytes.slice(12) }, bits: bits - 96 };
  return { ip: { bytes }, bits };
}

function readPrefix(name, value) {
  operandOf(name, 1, value, 'string');
  const prefix = parseCIDR(value);
  if (!prefix) throw builtinError(name, 'invalid CIDR address: ' + value);
  return prefix;
}

function readTarget(name, value) {
  // OPA's shared argument parser calls this operand 1 on either side.
  operandOf(name, 1, value, 'string');
  const ip = parseIP(value);
  if (ip) return { ip, bits: ip.bytes.length * 8 };
  const prefix = parseCIDR(value);
  if (!prefix) throw builtinError(name, 'not a valid textual representation of an IP address or CIDR: ' + value);
  return prefix;
}

function includes(outer, inner) {
  const left = outer.ip.bytes;
  const right = inner.ip.bytes;
  if (left.length !== right.length || outer.bits > inner.bits) return false;
  return left.every((byte, i) => byte === (right[i] & mask(outer.bits - i * 8)));
}

function contains([a, b], { name } = { name: 'net.cidr_contains' }) {
  return includes(readPrefix(name, a), readTarget(name, b));
}

function intersects([a, b]) {
  const left = readPrefix('net.cidr_intersects', a);
  const right = readPrefix('net.cidr_intersects', b);
  return left.bits <= right.bits ? includes(left, right) : includes(right, left);
}

defineBuiltin('net.cidr_is_valid', { fn: ([s]) => parseCIDR(s) !== null });
defineBuiltin('net.cidr_contains', { fn: contains });
defineBuiltin('net.cidr_intersects', { fn: intersects });
