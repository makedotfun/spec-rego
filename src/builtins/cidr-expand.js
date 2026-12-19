// L084-cidr-expand: net.cidr_expand.
// OPA's net.cidr_expand (topdown/net.go): expands a valid IPv4 or IPv6 CIDR block into the set
// of all host IP address strings within the prefix.

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { setOf } from '../core/value.js';

const PREFIX_RE = /^(?:0|[1-9][0-9]*)$/;
const OCTET_RE = /^(?:0|[1-9][0-9]*)$/;
const HEX_RE = /^[0-9a-fA-F]{1,4}$/;

function parseIPv4(s) {
  const parts = s.split('.');
  if (parts.length !== 4) return null;
  let val = 0n;
  for (const p of parts) {
    if (!OCTET_RE.test(p)) return null;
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
  let groups = [];
  if (right.length > 0 && right[right.length - 1].includes('.')) {
    const v4 = parseIPv4(right.pop());
    if (v4 === null) return null;
    right.push(Number(v4 >> 16n).toString(16), Number(v4 & 0xffffn).toString(16));
  } else if (halves.length === 1 && left.length > 0 && left[left.length - 1].includes('.')) {
    const v4 = parseIPv4(left.pop());
    if (v4 === null) return null;
    left.push(Number(v4 >> 16n).toString(16), Number(v4 & 0xffffn).toString(16));
  }
  if (halves.length === 1) {
    if (left.length !== 8) return null;
    groups = left;
  } else {
    const missing = 8 - left.length - right.length;
    if (missing < 1) return null;
    groups = [...left, ...Array(missing).fill('0'), ...right];
  }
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

function builtinCidrExpand([raw]) {
  const s = operandOf('net.cidr_expand', 1, raw, 'string');
  const slash = s.indexOf('/');
  if (slash === -1 || s.indexOf('/', slash + 1) !== -1) {
    throw builtinError('net.cidr_expand', `invalid CIDR address: ${s}`);
  }
  const ipStr = s.slice(0, slash);
  const pStr = s.slice(slash + 1);
  if (!PREFIX_RE.test(pStr)) throw builtinError('net.cidr_expand', `invalid CIDR address: ${s}`);
  const prefix = Number(pStr);
  const v4 = parseIPv4(ipStr);
  const isV4 = v4 !== null;
  const ip = isV4 ? v4 : parseIPv6(ipStr);
  const bits = isV4 ? 32 : 128;
  if (ip === null || prefix > bits) throw builtinError('net.cidr_expand', `invalid CIDR address: ${s}`);
  const hostBits = BigInt(bits - prefix);
  const base = (ip >> hostBits) << hostBits;
  const count = 1n << hostBits;
  const fmt = isV4 ? formatIPv4 : formatIPv6;
  const out = [];
  for (let i = 0n; i < count; i++) out.push(fmt(base + i));
  return setOf(out);
}

defineBuiltin('net.cidr_expand', { fn: builtinCidrExpand });
// throws this leaf's not-implemented RegoError; the leaf's pull request replaces it whole.

import { notImplemented } from '../core/errors.js';
import { defineBuiltin } from '../core/registry.js';

const LEAF = 'L084-cidr-expand';
const stub = () => notImplemented(LEAF);

defineBuiltin('net.cidr_expand', { fn: stub });
