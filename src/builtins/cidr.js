// L082-cidr: net.cidr_is_valid, net.cidr_contains, net.cidr_intersects. Its row is in DESIGN.md
// "Leaves".
//
// OPA v1.23.0 (v1/topdown/cidr.go) over Go's net.ParseCIDR and net.ParseIP, which read an address
// as netip.ParseAddr does and refuse a zone:
// - an IPv4 address is four decimal fields, no leading zero, each at most 255;
// - an IPv6 address is hex groups of at most four digits, one `::` standing for at least one group
//   of zeros, and an embedded IPv4 address only in place of the final two groups;
// - a CIDR is an address, `/`, and a decimal prefix length (leading zeros allowed) no greater
//   than the address's bit length, 32 for IPv4 and 128 for IPv6 (an IPv4-mapped IPv6 address
//   counts as IPv6 here). The network is the address masked to that length: four bytes for an
//   IPv4 CIDR, sixteen for an IPv6 one.
// A bad CIDR is an eval_builtin_error with Go's message, `invalid CIDR address: <text>`;
// net.cidr_is_valid answers false for it instead, and for a non-string too. The other two check
// their operands as strings in OPA's order (the first operand parsed before the second is even
// checked, and a type error names operand 1 for either, as OPA's StringOperand call does).
//
// net.cidr_contains(a, b): a must be a CIDR; b is read as an IP address first and as a CIDR only
// when it is not one, and is neither is `not a valid textual representation of an IP address or
// CIDR: <text>`. Containment is Go's (*net.IPNet).Contains, IPv4-mapped addresses included: a
// mapped address or network is read through its last four bytes, so `::/0` contains no IPv4
// network and `0.0.0.0/0` no IPv6 one. When both networks are plain IPv6 (sixteen bytes, not
// IPv4-mapped) OPA compares prefixes instead, so `::/80` contains itself even though its last
// address is IPv4-mapped; otherwise a network contains a CIDR when it contains both its first
// and its last address. net.cidr_intersects(a, b) is either network containing the other's
// network address, host bits masked away first.

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

const isDigit = (ch) => ch >= '0' && ch <= '9';

// Go's parseIPv4Fields over s: the four fields, or null.
function ipv4Fields(s) {
  const fields = [0, 0, 0, 0];
  let val = 0;
  let pos = 0;
  let digLen = 0;
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    if (isDigit(ch)) {
      if (digLen === 1 && val === 0) return null;
      val = val * 10 + (ch.charCodeAt(0) - 48);
      digLen += 1;
      if (val > 255) return null;
    } else if (ch === '.') {
      if (i === 0 || i === s.length - 1 || s[i - 1] === '.' || pos === 3) return null;
      fields[pos] = val;
      pos += 1;
      val = 0;
      digLen = 0;
    } else return null;
  }
  if (pos < 3) return null;
  fields[3] = val;
  return fields;
}

const hexDigit = (ch) => '0123456789abcdef'.indexOf(ch.toLowerCase());

// One hex group at the start of s: its value and length, or null. More than four digits fails,
// however small the value, as netip has it.
function hexGroup(s) {
  let acc = 0;
  let off = 0;
  while (off < s.length && hexDigit(s[off]) >= 0) {
    if (off > 3) return null;
    acc = acc * 16 + hexDigit(s[off]);
    off += 1;
  }
  return off === 0 ? null : { acc, off };
}

// The embedded IPv4 tail of an IPv6 address, at byte i of ip: the new i, or -1.
function embeddedIPv4(s, ip, i, ellipsis) {
  if ((ellipsis < 0 && i !== 12) || i + 4 > 16) return -1;
  const fields = ipv4Fields(s);
  if (fields === null) return -1;
  ip.splice(i, 4, ...fields);
  return i + 4;
}

function expandEllipsis(ip, i, ellipsis) {
  if (i >= 16) return ellipsis < 0;
  if (ellipsis < 0) return false;
  const n = 16 - i;
  for (let j = i - 1; j >= ellipsis; j -= 1) ip[j + n] = ip[j];
  for (let j = ellipsis; j < ellipsis + n; j += 1) ip[j] = 0;
  return true;
}

// Go's parseIPv6 (netip's), a zone refused: the sixteen bytes, or null.
function ipv6Bytes(text) {
  if (text.includes('%')) return null;
  const ip = new Array(16).fill(0);
  let s = text;
  let ellipsis = -1;
  if (s.startsWith('::')) {
    ellipsis = 0;
    s = s.slice(2);
    if (s === '') return ip;
  }
  let i = 0;
  while (i < 16) {
    const group = hexGroup(s);
    if (group === null) return null;
    if (group.off < s.length && s[group.off] === '.') {
      i = embeddedIPv4(s, ip, i, ellipsis);
      if (i < 0) return null;
      s = '';
      break;
    }
    ip[i] = group.acc >> 8;
    ip[i + 1] = group.acc & 0xff;
    i += 2;
    s = s.slice(group.off);
    if (s === '') break;
    if (s[0] !== ':' || s.length === 1) return null;
    s = s.slice(1);
    if (s[0] === ':') {
      if (ellipsis >= 0) return null;
      ellipsis = i;
      s = s.slice(1);
      if (s === '') break;
    }
  }
  if (s !== '' || !expandEllipsis(ip, i, ellipsis)) return null;
  return ip;
}

// netip.ParseAddr as Go's net.ParseIP keeps it: {bytes, is4} with bytes the sixteen-byte form,
// or null. The first `.`, `:` or `%` decides how the text is read.
function parseAddr(text) {
  for (const ch of text) {
    if (ch === '.') {
      const fields = ipv4Fields(text);
      return fields === null ? null : { bytes: [...new Array(10).fill(0), 255, 255, ...fields], is4: true };
    }
    if (ch === ':') {
      const bytes = ipv6Bytes(text);
      return bytes === null ? null : { bytes, is4: false };
    }
    if (ch === '%') return null;
  }
  return null;
}

const maskBytes = (ones, bits) => Array.from({ length: bits / 8 }, (_, i) => {
  const n = ones - i * 8;
  return n >= 8 ? 255 : n <= 0 ? 0 : (255 << (8 - n)) & 255;
});

// Go's net.ParseCIDR: {ip, mask, ones} with ip the masked network address (four bytes for an
// IPv4 CIDR, sixteen for an IPv6 one), or null.
function parseCIDRNet(text) {
  const slash = text.indexOf('/');
  if (slash < 0) return null;
  const addr = parseAddr(text.slice(0, slash));
  const maskText = text.slice(slash + 1);
  if (addr === null || maskText === '' || ![...maskText].every(isDigit)) return null;
  const bits = addr.is4 ? 32 : 128;
  let ones = 0;
  for (const ch of maskText) ones = Math.min(bits + 1, ones * 10 + (ch.charCodeAt(0) - 48));
  if (ones > bits) return null;
  const mask = maskBytes(ones, bits);
  const raw = addr.is4 ? addr.bytes.slice(12) : addr.bytes;
  return { ip: raw.map((b, i) => b & mask[i]), mask, ones };
}

// parseCIDR(text): the {ip, bits} prefix of the CIDR `text` — ip the masked network address as
// an array of bytes, four for IPv4 and sixteen for IPv6, bits the prefix length — or null.
export function parseCIDR(text) {
  const net = typeof text === 'string' ? parseCIDRNet(text) : null;
  return net === null ? null : { ip: net.ip, bits: net.ones };
}

// parseIP(text): the address of the IP `text` as {bytes}, its sixteen bytes (an IPv4 address in
// IPv4-mapped form, as Go's net.ParseIP answers), or null.
export function parseIP(text) {
  const addr = typeof text === 'string' ? parseAddr(text) : null;
  return addr === null ? null : { bytes: addr.bytes };
}

const to4 = (bytes) => (bytes.length === 4
  ? bytes
  : bytes.slice(0, 10).every((b) => b === 0) && bytes[10] === 255 && bytes[11] === 255
    ? bytes.slice(12)
    : null);

// Go's (*net.IPNet).Contains over a network from parseCIDRNet and an address's bytes (four or
// sixteen): a mapped address is read as its last four bytes, and a mapped network likewise,
// its mask's last four bytes standing for the whole.
function netContains(net, bytes) {
  const nn = to4(net.ip) ?? net.ip;
  const mask = net.mask.length === 16 && nn.length === 4 ? net.mask.slice(12) : net.mask;
  const ip = to4(bytes) ?? bytes;
  return ip.length === nn.length && nn.every((b, i) => (b & mask[i]) === (ip[i] & mask[i]));
}

const isPlainIPv6Net = (net) => net.ip.length === 16 && to4(net.ip) === null;

// The last address of a network, as OPA's getLastIP: the network address with every host bit set.
function lastIP(net) {
  const bits = net.mask.length * 8;
  if (net.ones === bits) return net.ip;
  let value = 0n;
  for (const b of net.ip) value = value * 256n + BigInt(b);
  value |= (1n << BigInt(bits - net.ones)) - 1n;
  return net.ip.map((_, i) => Number((value >> BigInt((net.ip.length - 1 - i) * 8)) & 255n));
}

function cidrOperand(name, value) {
  const text = operandOf(name, 1, value, 'string');
  const net = parseCIDRNet(text);
  if (net === null) throw builtinError(name, `invalid CIDR address: ${text}`);
  return net;
}

defineBuiltin('net.cidr_is_valid', {
  fn: ([value]) => typeof value === 'string' && parseCIDRNet(value) !== null,
});

defineBuiltin('net.cidr_contains', {
  fn: ([a, b]) => {
    const netA = cidrOperand('net.cidr_contains', a);
    const text = operandOf('net.cidr_contains', 1, b, 'string');
    const addr = parseAddr(text);
    if (addr !== null) return netContains(netA, addr.bytes);
    const netB = parseCIDRNet(text);
    if (netB === null) {
      throw builtinError('net.cidr_contains',
        `not a valid textual representation of an IP address or CIDR: ${text}`);
    }
    if (isPlainIPv6Net(netA) && isPlainIPv6Net(netB)) {
      return netA.ones <= netB.ones
        && netA.ip.every((byte, i) => byte === (netB.ip[i] & netA.mask[i]));
    }
    return netContains(netA, netB.ip) && netContains(netA, lastIP(netB));
  },
});

defineBuiltin('net.cidr_intersects', {
  fn: ([a, b]) => {
    const netA = cidrOperand('net.cidr_intersects', a);
    const netB = cidrOperand('net.cidr_intersects', b);
    return netContains(netA, netB.ip) || netContains(netB, netA.ip);
  },
});
