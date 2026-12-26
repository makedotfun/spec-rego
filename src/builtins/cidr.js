// L082-cidr: net.cidr_is_valid, net.cidr_contains, net.cidr_intersects (Go's net.ParseCIDR and ParseIP). Its row is
// in DESIGN.md "Leaves".
//
// Addresses are Go's net.IP byte arrays: parseIP gives netip.ParseAddr's 16 bytes (an IPv4 address in its IPv4-mapped
// form; no zone), parseCIDR an {ip, net} pair whose net is an IPNet as ParseCIDR builds it (4 bytes of address and
// mask for IPv4, 16 for IPv6, IPv4-mapped included) or null. IPNet's contains is Go's IPNet.Contains, and its covers
// is net.cidr_contains's reading of a second operand (an address, else a network, else null), so later leaves share
// it. As OPA's do, every string operand of these builtins is checked as operand 1.

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

const V4_PREFIX = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0xff, 0xff];
const hasV4Prefix = (ip) => ip.length === 16 && V4_PREFIX.every((b, i) => ip[i] === b);
const to4 = (ip) => (ip.length === 4 ? ip : hasV4Prefix(ip) ? ip.slice(12) : null);

function parseIPv4(s) {
  const parts = s.split('.');
  const ok = parts.length === 4 && parts.every((p) => /^(0|[1-9][0-9]{0,2})$/.test(p) && Number(p) <= 255);
  return ok ? parts.map(Number) : null;
}

// netip's IPv6 grammar (no zone): 16 bytes or null.
function parseIPv6(text) {
  const ip = new Array(16).fill(0);
  let [s, i, ellipsis] = [text, 0, -1];
  if (s.startsWith('::')) [s, ellipsis] = [s.slice(2), 0];
  while (s !== '' && i < 16) {
    const group = /^[0-9a-fA-F]{1,4}/.exec(s)?.[0];
    if (group === undefined) return null;
    if (s[group.length] === '.') {
      const v4 = (ellipsis >= 0 || i === 12) && i + 4 <= 16 ? parseIPv4(s) : null;
      if (v4 === null) return null;
      ip.splice(i, 4, ...v4);
      [s, i] = ['', i + 4];
      break;
    }
    const v = parseInt(group, 16);
    [ip[i], ip[i + 1], i, s] = [v >> 8, v & 255, i + 2, s.slice(group.length)];
    if (s === '') break;
    if (s[0] !== ':' || s.length === 1) return null;
    s = s.slice(1);
    if (s[0] === ':') {
      if (ellipsis >= 0) return null;
      [ellipsis, s] = [i, s.slice(1)];
    }
  }
  if (s !== '') return null;
  if (ellipsis < 0) return i === 16 ? ip : null;
  if (i === 16) return null;
  return [...ip.slice(0, ellipsis), ...new Array(16 - i).fill(0), ...ip.slice(ellipsis, i)];
}

// netip.ParseAddr without zones: {bytes (16), is4} or null.
function parseAddr(s) {
  for (const c of s) {
    if (c === '.') {
      const v4 = parseIPv4(s);
      return v4 && { bytes: [...V4_PREFIX, ...v4], is4: true };
    }
    if (c === ':') {
      const v6 = s.includes('%') ? null : parseIPv6(s);
      return v6 && { bytes: v6, is4: false };
    }
    if (c === '%') return null;
  }
  return null;
}

/** net.ParseIP: the address's 16 bytes, or null. */
export function parseIP(text) {
  return parseAddr(text)?.bytes ?? null;
}

// Go's IP.Mask.
function maskIP(ip, mask) {
  let [a, m] = [ip, mask];
  if (m.length === 16 && a.length === 4 && m.slice(0, 12).every((b) => b === 0xff)) m = m.slice(12);
  if (m.length === 4 && hasV4Prefix(a)) a = a.slice(12);
  return a.length === m.length ? a.map((b, i) => b & m[i]) : null;
}

// Go's IP.Equal.
function equalIP(a, b) {
  if (a === null || b === null) return a === b;
  if (a.length === b.length) return a.every((x, i) => x === b[i]);
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  return short.length === 4 && hasV4Prefix(long) && short.every((x, i) => x === long[12 + i]);
}

class IPNet {
  constructor(ip, mask) {
    this.ip = Object.freeze(ip);
    this.mask = Object.freeze(mask);
    this.ones = this.mask.reduce((n, b) => n + b.toString(2).replace(/0/g, '').length, 0);
    this.bits = this.mask.length * 8;
    Object.freeze(this);
  }

  /** Go's IPNet.Contains. */
  contains(address) {
    const nn = to4(this.ip) ?? (this.ip.length === 16 ? this.ip : null);
    const m = this.mask.length === 16 && nn?.length === 4 ? this.mask.slice(12) : this.mask;
    if (nn === null || nn.length !== m.length) return false;
    const x = to4(address) ?? address;
    return x.length === nn.length && x.every((b, i) => (nn[i] & m[i]) === (b & m[i]));
  }

  /** The network's last address (getLastIP). */
  lastIP() {
    const host = BigInt(this.bits - this.ones);
    const first = this.ip.reduce((n, b) => (n << 8n) | BigInt(b), 0n);
    const last = first | ((1n << host) - 1n);
    return Array.from({ length: this.bits / 8 }, (_, i) => Number((last >> BigInt(8 * (this.bits / 8 - 1 - i))) & 255n));
  }

  /** net.cidr_contains of this network and `text`: whether it holds that address or network; null if it is neither. */
  covers(text) {
    const ip = parseIP(text);
    if (ip !== null) return this.contains(ip);
    const other = parseCIDR(text)?.net;
    if (other === undefined) return null;
    const plainV6 = (n) => n.ip.length === 16 && n.mask.length === 16 && to4(n.ip) === null;
    if (plainV6(this) && plainV6(other)) return this.ones <= other.ones && equalIP(this.ip, maskIP(other.ip, this.mask));
    return this.contains(other.ip) && this.contains(other.lastIP());
  }
}

/** net.ParseCIDR: {ip (16 bytes), net (an IPNet)}, or null. */
export function parseCIDR(text) {
  const slash = text.indexOf('/');
  const addr = slash < 0 ? null : parseAddr(text.slice(0, slash));
  const digits = text.slice(slash + 1);
  if (addr === null || !/^[0-9]+$/.test(digits)) return null;
  const bits = addr.is4 ? 32 : 128;
  const ones = Number(digits);
  if (ones > bits) return null;
  const mask = Array.from({ length: bits / 8 }, (_, i) => 0xff & ~(0xff >> Math.min(8, Math.max(0, ones - 8 * i))));
  return { ip: addr.bytes, net: new IPNet(maskIP(addr.bytes, mask), mask) };
}

// getNetFromOperand: the IPNet operand `value` names, for builtin `name`.
function netOf(name, value) {
  const text = operandOf(name, 1, value, 'string');
  const parsed = parseCIDR(text);
  if (parsed === null) throw builtinError(name, `invalid CIDR address: ${text}`);
  return parsed.net;
}

defineBuiltin('net.cidr_is_valid', { fn: ([s]) => typeof s === 'string' && parseCIDR(s) !== null });

defineBuiltin('net.cidr_contains', {
  fn: ([a, b]) => {
    const NAME = 'net.cidr_contains';
    const covered = netOf(NAME, a).covers(operandOf(NAME, 1, b, 'string'));
    if (covered === null) throw builtinError(NAME, `not a valid textual representation of an IP address or CIDR: ${b}`);
    return covered;
  },
});

defineBuiltin('net.cidr_intersects', {
  fn: ([a, b]) => {
    const [x, y] = [netOf('net.cidr_intersects', a), netOf('net.cidr_intersects', b)];
    return x.contains(y.ip) || y.contains(x.ip);
  },
});
