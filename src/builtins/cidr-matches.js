// L083-cidr-matches: net.cidr_contains_matches. Its row is in DESIGN.md "Leaves".
//
// Each operand names a collection of addresses in one of four shapes: a lone string, an array, a set, or an
// object. The answer is the set of [key, key] pairs, one per containment, where a key is the string itself, an
// array index, a set element, or an object key, according to the operand's shape. A collection element is
// either the address string or a non-empty array whose first element is that string (a tuple carrying extra
// data, which the key of a set element keeps whole); anything else is the builtin error
// "operand <pos>: element must be string or non-empty array". An operand of any other type is the operand
// type error over {string, array, object, set}.
//
// The first operand's addresses must be CIDRs; the second's may be CIDRs or bare IP addresses, read as a
// CIDR first. A subnet is contained when both networks share a family, the first prefix is no longer than
// the second, and it covers the second's network address (host bits written in either address are masked
// off first); a bare address is contained by Go's IPNet.Contains, which reads an IPv4-mapped address as
// IPv4, so the families never contain each other. A malformed address is Go's
// "invalid CIDR address: <text>", raised as eval_builtin_error under the builtin's name.
//
// Parsing is Go's net.ParseCIDR / ParseIP, reproduced here because the parent leaf has not landed: a dotted
// quad is four decimal parts of 0-255 with no leading zero (a lone 0 aside); an IPv6 address is 1-4 hex
// digit groups, at most one "::" standing for at least one group of zeros, an optional trailing dotted
// quad, and no zone. A CIDR mask is a decimal length, 0-32 for an IPv4 or IPv4-mapped (::ffff:a.b.c.d)
// address -- whose network is the 4-byte one -- and 0-128 otherwise.

import { num } from '../core/number.js';
import { builtinError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray, isObject, isSet, setOf } from '../core/value.js';

const NAME = 'net.cidr_contains_matches';
const DIGITS = '0123456789';
const HEX = '0123456789abcdefABCDEF';

/** The four bytes of a strict dotted quad, or null. */
function quadBytes(text) {
  const parts = text.split('.');
  if (parts.length !== 4) return null;
  const out = [];
  for (const part of parts) {
    const bad = part === '' || part.length > 3 || (part.length > 1 && part.startsWith('0'))
      || [...part].some((c) => !DIGITS.includes(c));
    if (bad || Number(part) > 255) return null;
    out.push(Number(part));
  }
  return out;
}

/** The 16-bit groups of one side of an IPv6 address, a trailing dotted quad counting as two, or null. */
function sideGroups(text, quadAllowed) {
  if (text === '') return [];
  const parts = text.split(':');
  const groups = [];
  for (const [i, part] of parts.entries()) {
    if (part.includes('.')) {
      const quad = quadAllowed && i === parts.length - 1 ? quadBytes(part) : null;
      if (quad === null) return null;
      groups.push(quad[0] * 256 + quad[1], quad[2] * 256 + quad[3]);
    } else if (part === '' || part.length > 4 || [...part].some((c) => !HEX.includes(c))) {
      return null;
    } else {
      groups.push(parseInt(part, 16));
    }
  }
  return groups;
}

/** The sixteen bytes of an IPv6 address, or null. */
function ipv6Bytes(text) {
  const halves = text.split('::');
  if (halves.length > 2) return null;
  let groups;
  if (halves.length === 1) {
    groups = sideGroups(text, true);
    if (groups === null || groups.length !== 8) return null;
  } else {
    const left = sideGroups(halves[0], false);
    const right = sideGroups(halves[1], true);
    if (left === null || right === null || left.length + right.length > 7) return null;
    groups = left.concat(Array(8 - left.length - right.length).fill(0), right);
  }
  return groups.flatMap((g) => [Math.floor(g / 256), g % 256]);
}

/** The address bytes of an IP text (4 for a dotted quad, 16 for IPv6), or null. */
function ipBytes(text) {
  if (text === '') return null;
  return text.includes(':') ? ipv6Bytes(text) : quadBytes(text);
}

/** The 4 bytes of an IPv4-mapped address, or null when `bytes` is not one. */
function mappedQuad(bytes) {
  const mapped = bytes.length === 16 && bytes.slice(0, 10).every((b) => b === 0)
    && bytes[10] === 0xff && bytes[11] === 0xff;
  return mapped ? bytes.slice(12) : null;
}

/** `bytes` with every bit past the first `ones` cleared. */
function masked(bytes, ones) {
  return bytes.map((b, i) => {
    const keep = ones - i * 8;
    if (keep >= 8) return b;
    return keep <= 0 ? 0 : b - (b % 2 ** (8 - keep));
  });
}

/**
 * The prefix of a CIDR text as {network, bits, total} -- network the masked address bytes, total the family
 * size (32 or 128) -- or null when the text is no CIDR.
 */
function prefixOf(text) {
  const slash = text.indexOf('/');
  if (slash < 0) return null;
  const addr = ipBytes(text.slice(0, slash));
  const mask = text.slice(slash + 1);
  if (addr === null || mask === '' || [...mask].some((c) => !DIGITS.includes(c))) return null;
  const host = addr.length === 4 ? addr : mappedQuad(addr) ?? addr;
  const total = host.length * 8;
  const bits = Number(mask);
  if (bits > total) return null;
  return { network: masked(host, bits), bits, total };
}

/** Whether prefix `net` covers the address `bytes` (a mapped address reads as IPv4). */
function covers(net, bytes) {
  const ip = mappedQuad(bytes) ?? bytes;
  return ip.length === net.network.length
    && masked(ip, net.bits).every((b, i) => b === net.network[i]);
}

/** Whether prefix `net` contains `target`, a prefix or a bare address ({bytes}). */
function contains(net, target) {
  if (target.bytes !== undefined) return covers(net, target.bytes);
  return target.total === net.total && net.bits <= target.bits && covers(net, target.network);
}

/** The address text of a collection element, or the element error for operand `pos`. */
function elementText(pos, element) {
  if (typeof element === 'string') return element;
  if (isArray(element) && element.length > 0 && typeof element[0] === 'string') return element[0];
  throw builtinError(NAME, `operand ${pos}: element must be string or non-empty array`);
}

/**
 * The [key, parsed] entries of operand `pos`: `parse` turns each element's address text into its parsed
 * form (throwing on a malformed one), in the operand's own iteration order.
 */
function entries(pos, value, parse) {
  if (typeof value === 'string') return [[value, parse(value)]];
  if (isArray(value)) return value.map((e, i) => [num(i), parse(elementText(pos, e))]);
  if (isSet(value)) return value.values().map((e) => [e, parse(elementText(pos, e))]);
  if (isObject(value)) return value.entries().map(([k, v]) => [k, parse(elementText(pos, v))]);
  throw operandTypeError(NAME, pos, value, 'string', 'array', 'object', 'set');
}

function invalid(text) {
  throw builtinError(NAME, `invalid CIDR address: ${text}`);
}

/** A first-operand address: a CIDR prefix, or the invalid-CIDR error. */
function parseNet(text) {
  return prefixOf(text) ?? invalid(text);
}

/** A second-operand address: a CIDR prefix, else a bare IP, else the invalid-CIDR error. */
function parseTarget(text) {
  const prefix = prefixOf(text);
  if (prefix !== null) return prefix;
  const bytes = ipBytes(text);
  return bytes === null ? invalid(text) : { bytes };
}

function cidrContainsMatches([a, b]) {
  const nets = entries(1, a, parseNet);
  const targets = entries(2, b, parseTarget);
  const pairs = [];
  for (const [netKey, net] of nets) {
    for (const [targetKey, target] of targets) {
      if (contains(net, target)) pairs.push(arrayOf([netKey, targetKey]));
    }
  }
  return setOf(pairs);
}

defineBuiltin(NAME, { fn: cidrContainsMatches });
