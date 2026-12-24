// L082-cidr: net.cidr_is_valid, net.cidr_contains, net.cidr_intersects (Go's net.ParseCIDR and ParseIP). Its row is
// in DESIGN.md "Leaves".
//
// Parsing is Go's, as OPA v1.23.0 gets it from net.ParseCIDR / net.ParseIP
// (which are netip.ParseAddr underneath, with zones refused):
//
//   - IPv4 is four decimal octets, each 0-255 with no leading zero unless the
//     octet is exactly "0" ("010.0.0.0" is not an address).
//   - IPv6 is eight groups of 1-4 hex digits, one "::" at most and only
//     standing for at least one all-zero group, or fewer groups with a
//     trailing dotted IPv4 for the last 32 bits ("::ffff:192.0.2.1"). A zone
//     ("fe80::1%eth0") is not an address here.
//   - A CIDR is "<address>/<ones>": ones is decimal digits (leading zeros
//     allowed, as Go's dtoi reads them: "/08" is /8), 0-32 for a dotted IPv4
//     address and 0-128 for an IPv6 one, IPv4-mapped forms included
//     ("::ffff:192.0.2.0/120" parses, "/33" on a dotted address does not).
//     Host bits may be set; the prefix is the masked network address.
//
// The shapes exported for the leaves below (L083-L085):
//
//   parseIP(text)   -> {bytes} or null. bytes is 4 numbers for a dotted IPv4
//                      address, 16 for an IPv6 one -- an IPv4-mapped address
//                      keeps its 16 bytes, ffff and all.
//   parseCIDR(text) -> {ip, bits} or null, ip an address as parseIP returns
//                      it but masked to the prefix, bits the prefix length.
//                      One normalisation, Go's own: an IPv4-mapped prefix of
//                      96 bits or more is the IPv4 prefix it denotes in
//                      IPNet.Contains and IPNet.String, so
//                      "::ffff:10.0.0.0/104" is {ip: 10.0.0.0, bits: 8} and
//                      "::ffff:0.0.0.0/96" is 0.0.0.0/0. A mapped prefix
//                      shorter than /96 masks the ffff away and stays a
//                      16-byte prefix. So a prefix's family is its byte
//                      length, and bits is within that family.
//
// Containment then follows Go's IPNet.Contains, whose one surprise is that
// a bare IPv4-mapped address counts as IPv4: "10.0.0.0/8" contains
// "::ffff:10.1.2.3", but "::/0" does not contain "1.2.3.4" nor
// "::ffff:1.2.3.4", and "0.0.0.0/0" does not contain "::1". Across families
// nothing contains or intersects anything. Within a family a prefix
// contains a prefix when it is no longer and their first bits agree, and
// two prefixes intersect when their first min(bits) bits agree -- which is
// OPA's contains-the-first-and-last-address and either-contains-the-other's-
// start, said directly.
//
// net.cidr_is_valid is false for a non-string as for a malformed string,
// never an error (OPA swallows its own operand check there). The other two
// take two strings, both operand types checked before either is parsed.
// net.cidr_contains parses its first operand as a CIDR only -- a bare
// address there is Go's "invalid CIDR address: <text>" -- and its second as
// an IP first, then as a CIDR, failing with OPA's "not a valid textual
// representation of an IP address or CIDR: <text>". net.cidr_intersects
// parses both as CIDRs only, a bare address on either side being the same
// Go error. builtinError puts the builtin's name in front of each.

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isString } from '../core/value.js';

const GROUP = /^[0-9a-fA-F]{1,4}$/;
const OCTET = /^[0-9]+$/;

/** The 4 bytes of a dotted IPv4 address, or null (no leading zeros, as Go). */
function parseIPv4(text) {
  const parts = text.split('.');
  if (parts.length !== 4) return null;
  const bytes = [];
  for (const part of parts) {
    if (!OCTET.test(part) || (part.length > 1 && part[0] === '0')) return null;
    const value = Number(part);
    if (value > 255) return null;
    bytes.push(value);
  }
  return bytes;
}

/** The 16 bytes of an IPv6 address, or null. Zones never parse. */
function parseIPv6(text) {
  let rest = text;
  if (rest.includes('.')) {
    // A trailing dotted IPv4 stands for the last two groups.
    const colon = rest.lastIndexOf(':');
    const tail = colon === -1 ? null : parseIPv4(rest.slice(colon + 1));
    if (tail === null) return null;
    const hi = ((tail[0] << 8) | tail[1]).toString(16);
    const lo = ((tail[2] << 8) | tail[3]).toString(16);
    rest = `${rest.slice(0, colon)}:${hi}:${lo}`;
  }
  const halves = rest.split('::');
  if (halves.length > 2) return null;
  const groupsOf = (half) => (half === '' ? [] : half.split(':'));
  let groups;
  if (halves.length === 2) {
    const left = groupsOf(halves[0]);
    const right = groupsOf(halves[1]);
    // "::" stands for at least one all-zero group.
    if (left.length + right.length > 7) return null;
    groups = [...left, ...Array(8 - left.length - right.length).fill('0'), ...right];
  } else {
    groups = groupsOf(halves[0]);
    if (groups.length !== 8) return null;
  }
  const bytes = [];
  for (const group of groups) {
    if (!GROUP.test(group)) return null;
    const value = parseInt(group, 16);
    bytes.push(value >> 8, value & 0xff);
  }
  return bytes;
}

/** parseIP(text): the address of the IP `text` ({bytes}), or null. */
export function parseIP(text) {
  if (!isString(text)) return null;
  const bytes = text.includes(':') ? parseIPv6(text) : parseIPv4(text);
  return bytes === null ? null : { bytes };
}

/** Whether 16 bytes are an IPv4-mapped address, ::ffff:a.b.c.d. */
function isMapped(bytes) {
  return bytes.length === 16
    && bytes.slice(0, 10).every((byte) => byte === 0)
    && bytes[10] === 0xff && bytes[11] === 0xff;
}

/** `bytes` with every bit from `bits` on cleared. */
function masked(bytes, bits) {
  return bytes.map((byte, i) => {
    const keep = Math.min(Math.max(bits - i * 8, 0), 8);
    return byte & (0xff << (8 - keep)) & 0xff;
  });
}

/**
 * parseCIDR(text): the {ip, bits} prefix of the CIDR `text`, or null. ip is
 * the masked network address; an IPv4-mapped prefix of 96+ bits comes back
 * as the IPv4 prefix (4 bytes, bits - 96), as Go's IPNet reads it.
 */
export function parseCIDR(text) {
  if (!isString(text)) return null;
  const slash = text.indexOf('/');
  if (slash === -1) return null;
  const address = parseIP(text.slice(0, slash));
  if (address === null) return null;
  // Go's dtoi: decimal digits, leading zeros allowed, and a value past
  // 0xffffff does not parse at all, however many zeros precede it does not
  // matter -- the value is what is bounded.
  const mask = text.slice(slash + 1);
  if (!OCTET.test(mask)) return null;
  let bits = 0;
  for (const digit of mask) {
    bits = bits * 10 + (digit.charCodeAt(0) - 48);
    if (bits > 0xffffff) return null;
  }
  if (bits > address.bytes.length * 8) return null;
  const network = masked(address.bytes, bits);
  if (bits >= 96 && isMapped(network)) {
    return { ip: { bytes: network.slice(12) }, bits: bits - 96 };
  }
  return { ip: { bytes: network }, bits };
}

/** Whether the first `bits` bits of two same-length byte arrays agree. */
function agree(a, b, bits) {
  const x = masked(a, bits);
  const y = masked(b, bits);
  return x.every((byte, i) => byte === y[i]);
}

/**
 * Whether prefix `a` contains the address `bytes`. A bare IPv4-mapped
 * address counts as IPv4, as Go's IPNet.Contains converts it with To4.
 */
function containsAddress(a, bytes) {
  const view = isMapped(bytes) ? bytes.slice(12) : bytes;
  return view.length === a.ip.bytes.length && agree(a.ip.bytes, view, a.bits);
}

/** Whether prefix `a` contains prefix `b` whole. */
function containsPrefix(a, b) {
  return a.ip.bytes.length === b.ip.bytes.length
    && a.bits <= b.bits
    && agree(a.ip.bytes, b.ip.bytes, a.bits);
}

/**
 * The prefix as written, without mapped normalisation: 16 masked bytes and
 * the written bits for a colon-written prefix, else null. OPA's
 * net.cidr_contains keeps both sides in written form when both are
 * colon-written, so "::/0" contains "::ffff:10.0.0.0/104".
 */
function writtenPrefix(text) {
  const slash = text.indexOf('/');
  if (slash === -1 || !text.slice(0, slash).includes(':')) return null;
  const address = parseIP(text.slice(0, slash));
  const mask = text.slice(slash + 1);
  if (address === null || !OCTET.test(mask)) return null;
  let bits = 0;
  for (const digit of mask) {
    bits = bits * 10 + (digit.charCodeAt(0) - 48);
    if (bits > 0xffffff) return null;
  }
  if (bits > 128) return null;
  return { ip: { bytes: masked(address.bytes, bits) }, bits };
}

/** Whether prefixes `a` and `b` share any address. */
function intersects(a, b) {
  return a.ip.bytes.length === b.ip.bytes.length
    && agree(a.ip.bytes, b.ip.bytes, Math.min(a.bits, b.bits));
}

/** The two string operands of `name`, both types checked before any parsing. */
function operands(name, a, b) {
  return [operandOf(name, 1, a, 'string'), operandOf(name, 2, b, 'string')];
}

/** The prefix `text` names, or Go's builtin error for `name`. */
function prefixOperand(name, text) {
  const prefix = parseCIDR(text);
  if (prefix === null) throw builtinError(name, `invalid CIDR address: ${text}`);
  return prefix;
}

defineBuiltin('net.cidr_is_valid', {
  fn: ([value]) => isString(value) && parseCIDR(value) !== null,
});

defineBuiltin('net.cidr_contains', {
  fn: ([a, b]) => {
    const [left, right] = operands('net.cidr_contains', a, b);
    const prefix = prefixOperand('net.cidr_contains', left);
    const address = parseIP(right);
    if (address !== null) return containsAddress(prefix, address.bytes);
    const other = parseCIDR(right);
    if (other === null) {
      throw builtinError(
        'net.cidr_contains',
        `not a valid textual representation of an IP address or CIDR: ${right}`,
      );
    }
    const writtenLeft = writtenPrefix(left);
    const writtenRight = writtenPrefix(right);
    if (writtenLeft !== null && writtenRight !== null) {
      return containsPrefix(writtenLeft, writtenRight);
    }
    return containsPrefix(prefix, other);
  },
});

defineBuiltin('net.cidr_intersects', {
  fn: ([a, b]) => {
    const [left, right] = operands('net.cidr_intersects', a, b);
    return intersects(
      prefixOperand('net.cidr_intersects', left),
      prefixOperand('net.cidr_intersects', right),
    );
  },
});
