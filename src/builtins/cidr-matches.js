// L083-cidr-matches: net.cidr_contains_matches.
// OPA's net.cidr_contains_matches (topdown/net.go): returns the set of [key1, key2] pairs
// where each CIDR in operand 1 contains the CIDR or bare IP in operand 2.

import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray, isObject, isSet, isString, setOf } from '../core/value.js';

const NAME = 'net.cidr_contains_matches';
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

function parseRange(s, allowBareIP) {
  const slash = s.indexOf('/');
  if (slash === -1) {
    if (!allowBareIP) throw builtinError(NAME, `invalid CIDR address: ${s}`);
    const v4 = parseIPv4(s);
    if (v4 !== null) return { v4: true, start: v4, end: v4 };
    const v6 = parseIPv6(s);
    if (v6 !== null) {
      if ((v6 & V4_MAPPED_MASK) === V4_MAPPED_PREFIX) {
        const m = v6 & 0xffffffffn;
        return { v4: true, start: m, end: m };
      }
      return { v4: false, start: v6, end: v6 };
    }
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
    const m = v6 & 0xffffffffn;
    const shift = BigInt(128 - prefix);
    const start = (m >> shift) << shift;
    return { v4: true, start, end: start + (1n << shift) - 1n };
  }
  const shift = BigInt(128 - prefix);
  const start = (v6 >> shift) << shift;
  return { v4: false, start, end: start + (1n << shift) - 1n };
}

function extractString(pos, elem) {
  if (isString(elem)) return elem;
  if (isArray(elem) && elem.length > 0 && isString(elem[0])) return elem[0];
  throw builtinError(NAME, `operand ${pos}: element must be string or non-empty array`);
}

function collectEntries(pos, raw, allowBareIP) {
  const val = operandOf(NAME, pos, raw, 'string', 'array', 'set', 'object');
  if (isString(val)) return [{ key: val, range: parseRange(val, allowBareIP) }];
  const out = [];
  if (isArray(val)) {
    for (let i = 0; i < val.length; i++) {
      out.push({ key: num(i), range: parseRange(extractString(pos, val[i]), allowBareIP) });
    }
  } else if (isSet(val)) {
    for (const elem of val.values()) {
      out.push({ key: elem, range: parseRange(extractString(pos, elem), allowBareIP) });
    }
  } else if (isObject(val)) {
    for (const [k, v] of val.entries()) {
      out.push({ key: k, range: parseRange(extractString(pos, v), allowBareIP) });
    }
  }
  return out;
}

function builtinCidrMatches([rawCidrs, rawTargets]) {
  const cidrs = collectEntries(1, rawCidrs, false);
  const targets = collectEntries(2, rawTargets, true);
  const matches = [];
  for (const c of cidrs) {
    for (const t of targets) {
      if (c.range.v4 === t.range.v4 && c.range.start <= t.range.start && t.range.end <= c.range.end) {
        matches.push(arrayOf([c.key, t.key]));
      }
    }
  }
  return setOf(matches);
}

defineBuiltin('net.cidr_contains_matches', { fn: builtinCidrMatches });
