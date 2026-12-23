// L082-cidr: net.cidr_is_valid, net.cidr_contains, net.cidr_intersects (Go's net.ParseCIDR and ParseIP). Its row is
// in DESIGN.md "Leaves".
//
// The address grammar is Go's, not the looser one many parsers accept. An IPv4 address is four decimal octets,
// each 0-255, with no leading zero on a multi-digit octet ("010.0.0.1" is not an address) and nothing else: no
// sign, no space, no trailing dot, no short form. An IPv6 address is eight 1-4 digit hex groups, with "::" at
// most once standing for one or more all-zero groups, and an embedded IPv4 address allowed only as the last
// 32 bits ("::ffff:192.0.2.1"); a zone ("fe80::1%eth0") is not part of an address here, because Go's ParseIP
// takes no zone. A CIDR is an address, one "/", and a decimal prefix length (leading zeros allowed, no sign
// or space), at most 32 for IPv4 and 128 for IPv6; a bare address is not a CIDR.
//
// The questions follow OPA's own code over Go's net.IPNet, quirks included. A network is the masked address
// and mask ParseCIDR returns: four bytes for an IPv4 CIDR, sixteen for an IPv6 one -- an IPv4-mapped CIDR such
// as "::ffff:10.0.0.0/120" is sixteen bytes with a /120 mask, and one whose masked address is still mapped
// (prefix at least 96) behaves in Contains as the IPv4 network of its last 32 bits, while "::ffff:10.0.0.0/24"
// masks the ffff away and is the plain IPv6 network ::/24. Contains turns a mapped address into four bytes,
// so a plain IPv6 network contains neither an IPv4 nor a mapped address or network ("::/96" does not contain
// "::ffff:10.0.0.0/120"), and an IPv4 or mapped network contains no plain IPv6 one. cidr_contains tries the
// second operand as a bare address first, then as a CIDR: two plain IPv6 networks compare by prefix, anything
// else by whether the first contains the second network's first and last addresses. cidr_intersects asks
// whether either network Contains the other's network address. Host bits may be set and are masked off.
//
// A malformed CIDR operand is eval_builtin_error in Go's words, "invalid CIDR address: <text>"; a second
// operand of cidr_contains that is neither address nor CIDR is "not a valid textual representation of an IP
// address or CIDR: <text>". OPA checks the second operand's type as operand 1, and its error says so.
// net.cidr_is_valid never errors: a non-string, like a malformed string, answers false. The prefix length is
// Go's dtoi decimal: leading zeros are allowed ("10.0.0.0/024" is /24).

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
 * `ip` is the address bytes as written (4 or 16, host bits still set) and `bits` the prefix length. The
 * prefix length may carry leading zeros, as Go's dtoi allows.
 */
export function parseCIDR(text) {
  if (typeof text !== 'string') return null;
  const cut = text.indexOf('/');
  if (cut < 0 || text.indexOf('/', cut + 1) >= 0) return null;
  const ip = parseIP(text.slice(0, cut));
  if (ip === null) return null;
  const mask = text.slice(cut + 1);
  if (!DECIMAL.test(mask)) return null;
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

/** The network ParseCIDR returns for `text` ({ip, bits, total}: masked address, prefix, address bits), or null. */
function parseNet(text) {
  const prefix = parseCIDR(text);
  if (prefix === null) return null;
  const ip = prefix.ip.map((byte, i) => {
    const keep = Math.min(8, Math.max(0, prefix.bits - i * 8));
    return byte & ((0xff << (8 - keep)) & 0xff);
  });
  return { ip, bits: prefix.bits, total: prefix.ip.length * 8 };
}

/** Go's IP.To4: the last four bytes of an IPv4-mapped address (or an IPv4 address itself), else null. */
function to4(bytes) {
  if (bytes.length === 4) return bytes;
  const mapped = bytes.slice(0, 10).every((byte) => byte === 0) && bytes[10] === 0xff && bytes[11] === 0xff;
  return mapped ? bytes.slice(12) : null;
}

/** Go's (*IPNet).Contains: whether network `net` includes the address `bytes`. */
function netContains(net, bytes) {
  const nn = to4(net.ip) ?? net.ip;
  const ones = nn.length === 4 && net.total === 128 ? net.bits - 96 : net.bits;
  const ip = to4(bytes) ?? bytes;
  if (ip.length !== nn.length) return false;
  return prefixAgrees(nn, ip, ones);
}

/** Whether `net` is a plain IPv6 network: sixteen bytes whose masked address is not IPv4-mapped. */
function isPlainIPv6Net(net) {
  return net.ip.length === 16 && to4(net.ip) === null;
}

/** The last address of network `net`: its network address with every host bit set. */
function lastIP(net) {
  return net.ip.map((byte, i) => {
    const keep = Math.min(8, Math.max(0, net.bits - i * 8));
    return byte | (0xff >> keep);
  });
}

/**
 * The CIDR operand of `name` at `pos`, or Go's invalid-CIDR error naming the text as written. OPA reads every
 * CIDR operand through one helper that checks the type as operand 1, so a non-string second operand of
 * cidr_intersects is reported as operand 1; `pos` is that reported position.
 */
function cidrOperand(name, pos, value) {
  const text = operandOf(name, pos, value, 'string');
  const net = parseNet(text);
  if (net === null) throw builtinError(name, `invalid CIDR address: ${text}`);
  return net;
}

defineBuiltin('net.cidr_is_valid', {
  fn: (args) => typeof args[0] === 'string' && parseCIDR(args[0]) !== null,
});

defineBuiltin('net.cidr_contains', {
  fn: (args) => {
    const name = 'net.cidr_contains';
    const network = cidrOperand(name, 1, args[0]);
    const text = operandOf(name, 1, args[1], 'string');
    const address = parseIP(text);
    if (address !== null) return netContains(network, address.bytes);
    const subnet = parseNet(text);
    if (subnet === null) {
      throw builtinError(name, `not a valid textual representation of an IP address or CIDR: ${text}`);
    }
    if (isPlainIPv6Net(network) && isPlainIPv6Net(subnet)) {
      return network.bits <= subnet.bits && prefixAgrees(network.ip, subnet.ip, network.bits);
    }
    return netContains(network, subnet.ip) && netContains(network, lastIP(subnet));
  },
});

defineBuiltin('net.cidr_intersects', {
  fn: (args) => {
    const name = 'net.cidr_intersects';
    const a = cidrOperand(name, 1, args[0]);
    const b = cidrOperand(name, 1, args[1]);
    return netContains(a, b.ip) || netContains(b, a.ip);
  },
});
