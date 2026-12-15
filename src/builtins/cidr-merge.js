// L085-cidr-merge: net.cidr_merge. Its row is in DESIGN.md "Leaves".
//
// The operand is an array or a set of strings, each naming a CIDR or a bare IP address; the answer is the
// set of CIDR strings covering exactly the same addresses in the fewest prefixes: duplicates and contained
// prefixes vanish, and adjacent prefixes join whenever the union is itself a prefix (repeatedly, so a run
// of subnets can collapse several levels). IPv4 and IPv6 are merged apart and never join each other; the
// set itself orders the strings.
//
// Parsing is Go's net.ParseCIDR / net.ParseIP, reproduced here because the parent leaf has not landed: a
// dotted quad is four decimal parts of 0-255 with no leading zero (a lone 0 aside); an IPv6 address is
// 1-4 hex digit groups, at most one "::" standing for at least one group of zeros, an optional trailing
// dotted quad, and no zone. A mask is a decimal length. Host bits written in a CIDR are masked off.
// An IPv4-mapped IPv6 CIDR with a mask of 96-128 is the IPv4 prefix of mask-96 ("::ffff:10.0.0.0/104" is
// "10.0.0.0/8"), so it merges with plain IPv4 prefixes; a shorter mask stays IPv6, its network no longer
// mapped. A bare IPv4 address (a mapped one included) takes Go's classful DefaultMask -- /8 below
// 128.0.0.0, /16 below 192.0.0.0, /24 from there -- while a bare IPv6 address is the builtin error
// "IPv6 invalid: needs prefix length". Anything else malformed is Go's "invalid CIDR address: <text>",
// likewise eval_builtin_error under the builtin's name (undefined when not strict, as builtin errors are).
// Output addresses are Go's IPNet.String(): dotted quad, or lowercase IPv6 with the longest run of at
// least two zero groups (the first, on a tie) written "::".

import { builtinError, operandElementError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isSet, setOf } from '../core/value.js';

const NAME = 'net.cidr_merge';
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

function invalid(text) {
  throw builtinError(NAME, `invalid CIDR address: ${text}`);
}

/** The range of a CIDR text, or the invalid-CIDR error. */
function cidrRange(text) {
  const slash = text.indexOf('/');
  const addr = ipBytes(text.slice(0, slash));
  const mask = text.slice(slash + 1);
  if (addr === null || mask === '' || [...mask].some((c) => !DIGITS.includes(c))) invalid(text);
  const bits = Number(mask);
  if (bits > addr.length * 8) invalid(text);
  const quad = mappedQuad(addr);
  if (quad !== null && bits >= 96) return rangeOf(quad, bits - 96);
  return rangeOf(addr, bits);
}

/** The range of one element: a CIDR, or a bare address at its classful default mask. */
function entryRange(text) {
  if (text.includes('/')) return cidrRange(text);
  const addr = ipBytes(text);
  if (addr === null) invalid(text);
  const quad = addr.length === 4 ? addr : mappedQuad(addr);
  if (quad === null) throw builtinError(NAME, 'IPv6 invalid: needs prefix length');
  const bits = quad[0] < 128 ? 8 : quad[0] < 192 ? 16 : 24;
  return rangeOf(quad, bits);
}

/** `ranges` with overlapping and adjacent ranges of each family joined, sorted by family then start. */
function merged(ranges) {
  const sorted = [...ranges].sort((a, b) => a.total - b.total
    || (a.start < b.start ? -1 : a.start > b.start ? 1 : a.end > b.end ? -1 : a.end < b.end ? 1 : 0));
  const out = [];
  for (const range of sorted) {
    const last = out[out.length - 1];
    if (last !== undefined && last.total === range.total && range.start <= last.end + 1n) {
      if (range.end > last.end) last.end = range.end;
    } else {
      out.push({ ...range });
    }
  }
  return out;
}

/** The dotted-quad or Go-compressed IPv6 text of the address `value` in a family of `total` bits. */
function addressText(total, value) {
  const bytes = [];
  for (let i = total / 8 - 1; i >= 0; i--) bytes.push(Number((value >> BigInt(i * 8)) & 255n));
  if (total === 32) return bytes.join('.');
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

/** The fewest CIDR strings covering the merged range `range` exactly. */
function rangeCidrs(range) {
  const out = [];
  let start = range.start;
  while (start <= range.end) {
    const aligned = start === 0n ? 1n << BigInt(range.total) : start & -start;
    const remaining = range.end - start + 1n;
    const fits = 1n << BigInt(remaining.toString(2).length - 1);
    const size = aligned < fits ? aligned : fits;
    const bits = range.total - (size.toString(2).length - 1);
    out.push(`${addressText(range.total, start)}/${bits}`);
    start += size;
  }
  return out;
}

function cidrMerge([value]) {
  if (!isArray(value) && !isSet(value)) throw operandTypeError(NAME, 1, value, 'array', 'set');
  const elements = isArray(value) ? value : value.values();
  const texts = elements.map((e) => {
    if (typeof e !== 'string') throw operandElementError(NAME, 1, value, e, 'string');
    return e;
  });
  return setOf(merged(texts.map(entryRange)).flatMap(rangeCidrs));
}

defineBuiltin(NAME, { fn: cidrMerge });
