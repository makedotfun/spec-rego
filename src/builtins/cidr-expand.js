// L084-cidr-expand: net.cidr_expand. Its row is in DESIGN.md "Leaves".
//
// The operand is a string naming a CIDR; the answer is the set of address strings for every address in
// the prefix, network and broadcast included (so a /30 answers four strings, a /32 or /128 one). Host
// bits written in the address are masked off first: "192.168.1.1/30" expands 192.168.1.0 through
// 192.168.1.3. Being a set, the answer iterates in string order, not address order. There is no cap on
// the prefix size, as in OPA: a wide prefix answers (or tries to answer) all of its addresses.
//
// Parsing is Go's net.ParseCIDR, reproduced here because the parent leaf has not landed: a dotted quad
// is four decimal parts of 0-255 with no leading zero (a lone 0 aside); an IPv6 address is 1-4 hex
// digit groups, at most one "::" standing for at least one group of zeros, an optional trailing dotted
// quad, and no zone. The mask is a decimal length (leading zeros accepted, a sign not), 0-32 for a
// dotted quad and 0-128 for an IPv6 address. An IPv4-mapped IPv6 CIDR with a mask of 96-128 is the
// IPv4 prefix of mask-96 ("::ffff:192.168.1.1/126" expands 192.168.1.0 through 192.168.1.3); a shorter
// mask stays IPv6, its masked network no longer mapped. Anything malformed -- a bare address with no
// mask included -- is Go's "invalid CIDR address: <text>", raised as eval_builtin_error under the
// builtin's name. Output addresses are Go's IP.String(): dotted quad (mapped addresses included), or
// lowercase IPv6 with the longest run of at least two zero groups (the first, on a tie) written "::".

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { setOf } from '../core/value.js';

const NAME = 'net.cidr_expand';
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

/** The range {total, start, end} of the prefix `bytes`/`bits`, host bits masked off. */
function rangeOf(bytes, bits) {
  const total = bytes.length * 8;
  let value = 0n;
  for (const b of bytes) value = value * 256n + BigInt(b);
  const host = BigInt(total - bits);
  const start = (value >> host) << host;
  return { total, start, end: start + (1n << host) - 1n };
}

/** The range of a CIDR text, or the invalid-CIDR error. */
function cidrRange(text) {
  const slash = text.indexOf('/');
  const addr = slash < 0 ? null : ipBytes(text.slice(0, slash));
  const mask = slash < 0 ? '' : text.slice(slash + 1);
  if (addr === null || mask === '' || [...mask].some((c) => !DIGITS.includes(c))) {
    throw builtinError(NAME, `invalid CIDR address: ${text}`);
  }
  const bits = Number(mask);
  if (bits > addr.length * 8) throw builtinError(NAME, `invalid CIDR address: ${text}`);
  const quad = mappedQuad(addr);
  if (quad !== null && bits >= 96) return rangeOf(quad, bits - 96);
  return rangeOf(addr, bits);
}

/** The dotted-quad or Go-compressed IPv6 text of the address `value` in a family of `total` bits. */
function addressText(total, value) {
  const bytes = [];
  for (let i = total / 8 - 1; i >= 0; i--) bytes.push(Number((value >> BigInt(i * 8)) & 255n));
  if (total === 32) return bytes.join('.');
  const quad = mappedQuad(bytes);
  if (quad !== null) return quad.join('.');
  const groups = [];
  for (let i = 0; i < 8; i++) groups.push(bytes[2 * i] * 256 + bytes[2 * i + 1]);
  let best = -1;
  let bestLen = 0;
  for (let i = 0; i < 8;) {
    let j = i;
    while (j < 8 && groups[j] === 0) j++;
    if (j - i > bestLen) { best = i; bestLen = j - i; }
    i = j + 1;
  }
  const hex = groups.map((g) => g.toString(16));
  if (bestLen < 2) return hex.join(':');
  return `${hex.slice(0, best).join(':')}::${hex.slice(best + bestLen).join(':')}`;
}

function cidrExpand([value]) {
  const range = cidrRange(operandOf(NAME, 1, value, 'string'));
  const out = [];
  for (let at = range.start; at <= range.end; at++) out.push(addressText(range.total, at));
  return setOf(out);
}

defineBuiltin(NAME, { fn: cidrExpand });
