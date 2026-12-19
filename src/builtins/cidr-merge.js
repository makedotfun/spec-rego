// L085-cidr-merge: net.cidr_merge.
// OPA's net.cidr_merge (topdown/net.go): merges overlapping or adjacent IPv4 and IPv6 CIDRs
// (and bare IPv4 addresses using Go's classful DefaultMask) into minimal canonical CIDR prefixes.

import { builtinError, operandError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isSet, isString, setOf } from '../core/value.js';

const NAME = 'net.cidr_merge';
const NUM_RE = /^(?:0|[1-9][0-9]*)$/;
const HEX_RE = /^[0-9a-fA-F]{1,4}$/;
const V4_MAPPED_PREFIX = 0xffff00000000n;
const V4_MAPPED_MASK = ~0xffffffffn;

function parseIPv4(s) {
  const parts = s.split('.');
  if (parts.length !== 4) return null;
  let val = 0n;
  for (const p of parts) {
    if (!NUM_RE.test(p)) return null;
    const n = Number(p);
    if (n > 255) return null;
    val = (val << 8n) | BigInt(n);
  }
  return val;
}

function parseIPv6(s) {
  const halves = s.split('::');
  if (halves.length > 2) return null;
  const left = halves[0] === '' ? [] : halves[0].split(':');
  const right = halves.length === 2 && halves[1] !== '' ? halves[1].split(':') : [];
  const tail = right.length > 0 ? right : left;
  if (tail.length > 0 && tail[tail.length - 1].includes('.')) {
    const v4 = parseIPv4(tail.pop());
    if (v4 === null) return null;
    tail.push(Number(v4 >> 16n).toString(16), Number(v4 & 0xffffn).toString(16));
  }
  const missing = halves.length === 2 ? 8 - left.length - right.length : 0;
  if ((halves.length === 1 && left.length !== 8) || (halves.length === 2 && missing < 1)) return null;
  const groups = halves.length === 1 ? left : [...left, ...Array(missing).fill('0'), ...right];
  let val = 0n;
  for (const g of groups) {
    if (!HEX_RE.test(g)) return null;
    val = (val << 16n) | BigInt(parseInt(g, 16));
  }
  return val;
}

function formatIPv4(v) {
  return `${(v >> 24n) & 255n}.${(v >> 16n) & 255n}.${(v >> 8n) & 255n}.${v & 255n}`;
}

function formatIPv6(v) {
  const groups = [];
  for (let i = 7; i >= 0; i--) groups.push(Number((v >> BigInt(i * 16)) & 0xffffn));
  let bestStart = -1;
  let bestLen = 0;
  for (let i = 0; i < 8; i++) {
    if (groups[i] !== 0) continue;
    let j = i;
    while (j < 8 && groups[j] === 0) j++;
    if (j - i > bestLen && j - i >= 2) { bestStart = i; bestLen = j - i; }
    i = j;
  }
  if (bestStart === -1) return groups.map((g) => g.toString(16)).join(':');
  const left = groups.slice(0, bestStart).map((g) => g.toString(16)).join(':');
  const right = groups.slice(bestStart + bestLen).map((g) => g.toString(16)).join(':');
  return `${left}::${right}`;
}

function defaultV4Prefix(v4) {
  const first = Number((v4 >> 24n) & 255n);
  if (first < 0x80) return 8;
  if (first < 0xc0) return 16;
  return 24;
}

function parseEntry(s) {
  const slash = s.indexOf('/');
  if (slash === -1) {
    const v4 = parseIPv4(s);
    if (v4 !== null) {
      const shift = BigInt(32 - defaultV4Prefix(v4));
      const start = (v4 >> shift) << shift;
      return { v4: true, start, end: start + (1n << shift) - 1n };
    }
    if (parseIPv6(s) !== null) throw builtinError(NAME, 'IPv6 invalid: needs prefix length');
    throw builtinError(NAME, `invalid CIDR or IP address: ${s}`);
  }
  const ipStr = s.slice(0, slash);
  const pStr = s.slice(slash + 1);
  if (!NUM_RE.test(pStr)) throw builtinError(NAME, `invalid CIDR address: ${s}`);
  const prefix = Number(pStr);
  const v4 = parseIPv4(ipStr);
  if (v4 !== null) {
    if (prefix > 32) throw builtinError(NAME, `invalid CIDR address: ${s}`);
    const shift = BigInt(32 - prefix);
    const start = (v4 >> shift) << shift;
    return { v4: true, start, end: start + (1n << shift) - 1n };
  }
  const v6 = parseIPv6(ipStr);
  if (v6 === null || prefix > 128) throw builtinError(NAME, `invalid CIDR address: ${s}`);
  if (prefix >= 96 && (v6 & V4_MAPPED_MASK) === V4_MAPPED_PREFIX) {
    const mappedV4 = v6 & 0xffffffffn;
    const shift = BigInt(128 - prefix);
    const start = (mappedV4 >> shift) << shift;
    return { v4: true, start, end: start + (1n << shift) - 1n };
  }
  const shift = BigInt(128 - prefix);
  const start = (v6 >> shift) << shift;
  return { v4: false, start, end: start + (1n << shift) - 1n };
}

function mergeRanges(ranges, bits, fmt) {
  if (ranges.length === 0) return [];
  ranges.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : b.end > a.end ? 1 : -1));
  const merged = [ranges[0]];
  for (let i = 1; i < ranges.length; i++) {
    const prev = merged[merged.length - 1];
    if (ranges[i].start <= prev.end + 1n) {
      if (ranges[i].end > prev.end) prev.end = ranges[i].end;
    } else {
      merged.push({ ...ranges[i] });
    }
  }
  const out = [];
  for (const { start, end } of merged) {
    let cur = start;
    while (cur <= end) {
      let hostBits = 0;
      while (hostBits < bits) {
        const nextSize = 1n << BigInt(hostBits + 1);
        if ((cur & (nextSize - 1n)) !== 0n || cur + nextSize - 1n > end) break;
        hostBits++;
      }
      out.push(`${fmt(cur)}/${bits - hostBits}`);
      cur += 1n << BigInt(hostBits);
    }
  }
  return out;
}

function builtinCidrMerge([raw]) {
  const col = operandOf(NAME, 1, raw, 'array', 'set');
  const items = isSet(col) ? col.values() : col;
  const v4Ranges = [];
  const v6Ranges = [];
  for (const item of items) {
    if (!isString(item)) throw operandError(NAME, 1, 'must be array or set of strings');
    const parsed = parseEntry(item);
    if (parsed.v4) v4Ranges.push({ start: parsed.start, end: parsed.end });
    else v6Ranges.push({ start: parsed.start, end: parsed.end });
  }
  return setOf([...mergeRanges(v4Ranges, 32, formatIPv4), ...mergeRanges(v6Ranges, 128, formatIPv6)]);
}

defineBuiltin('net.cidr_merge', { fn: builtinCidrMerge });
