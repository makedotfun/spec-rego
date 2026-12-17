// L082-cidr: Go net/netip and net.ParseIP/ParseCIDR address parsing, formatting, masks and
// containment. Addresses inside IPNet keep Go's byte layout: a parsed IPv4 literal becomes the
// 16-byte v4-in-v6 form with a 4-byte /32 mask, so the network's own bytes are 4 bytes while
// mapped IPv6 networks keep 16 bytes and are trimmed by networkNumberAndMask as Go does.

const MAPPED_PREFIX = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 255, 255];

function parseV4(text) {
  const parts = text.split('.');
  if (parts.length !== 4) return null;
  const out = [];
  for (const part of parts) {
    if (part.length === 0 || part.length > 3) return null;
    if (part.length > 1 && part[0] === '0') return null;
    let n = 0;
    for (const ch of part) {
      if (ch < '0' || ch > '9') return null;
      n = n * 10 + (ch.charCodeAt(0) - 48);
    }
    if (n > 255) return null;
    out.push(n);
  }
  return out;
}

function hexGroup(text) {
  if (text.length === 0 || text.length > 4) return null;
  let n = 0;
  for (const ch of text) {
    let v;
    if (ch >= '0' && ch <= '9') v = ch.charCodeAt(0) - 48;
    else if (ch >= 'a' && ch <= 'f') v = ch.charCodeAt(0) - 87;
    else if (ch >= 'A' && ch <= 'F') v = ch.charCodeAt(0) - 55;
    else return null;
    n = n * 16 + v;
  }
  return n;
}

function v6Groups(parts) {
  if (parts.length === 1 && parts[0] === '') return [];
  const out = [];
  for (const part of parts) {
    const v = hexGroup(part);
    if (v === null) return null;
    out.push(v);
  }
  return out;
}

function bytesFromGroups(left, right) {
  const full = [...left];
  const zeros = 8 - left.length - right.length;
  for (let i = 0; i < zeros; i += 1) full.push(0);
  full.push(...right);
  const bytes = [];
  for (const g of full) bytes.push(g >> 8, g & 255);
  return bytes;
}

function parseV6(text) {
  let s = text;
  if (s === '' || s.includes('%')) return null;
  if (s.includes('.')) {
    const colon = s.lastIndexOf(':');
    if (colon < 0) return null;
    const v4 = parseV4(s.slice(colon + 1));
    if (v4 === null) return null;
    const hi = ((v4[0] << 8) | v4[1]).toString(16);
    const lo = ((v4[2] << 8) | v4[3]).toString(16);
    s = `${s.slice(0, colon)}:${hi}:${lo}`;
  }
  const dbl = s.indexOf('::');
  if (dbl !== -1 && s.indexOf('::', dbl + 1) !== -1) return null;
  if (dbl === -1) {
    const groups = v6Groups(s.split(':'));
    if (groups === null || groups.length !== 8) return null;
    return bytesFromGroups(groups, []);
  }
  const left = v6Groups(s.slice(0, dbl).split(':'));
  const right = v6Groups(s.slice(dbl + 2).split(':'));
  if (left === null || right === null || left.length + right.length >= 8) return null;
  return bytesFromGroups(left, right);
}

/** parseAddr(text): { bytes (16), bitLen (32 for dotted v4, else 128) } or null. */
export function parseAddr(text) {
  if (text.includes(':')) {
    const bytes = parseV6(text);
    return bytes === null ? null : { bytes, bitLen: 128 };
  }
  const v4 = parseV4(text);
  return v4 === null ? null : { bytes: [...MAPPED_PREFIX, ...v4], bitLen: 32 };
}

export function to4(bytes) {
  if (bytes.length === 4) return bytes;
  if (bytes.length !== 16) return null;
  for (let i = 0; i < 10; i += 1) if (bytes[i] !== 0) return null;
  if (bytes[10] !== 255 || bytes[11] !== 255) return null;
  return bytes.slice(12);
}

export function maskForBits(bits, bitLen) {
  const out = [];
  const count = bitLen / 8;
  for (let i = 0; i < count; i += 1) {
    const left = bits - i * 8;
    if (left >= 8) out.push(255);
    else if (left <= 0) out.push(0);
    else out.push(255 ^ (255 >> left));
  }
  return out;
}

function maskLength(mask) {
  let ones = 0;
  let sawZero = false;
  for (const b of mask) {
    for (let k = 7; k >= 0; k -= 1) {
      if ((b >> k) & 1) {
        if (sawZero) return -1;
        ones += 1;
      } else sawZero = true;
    }
  }
  return ones;
}

export function ipMask(ip, mask) {
  let a = ip;
  let m = mask;
  if (m.length === 16 && a.length === 4 && m.slice(0, 12).every((b) => b === 255)) m = m.slice(12);
  if (m.length === 4 && a.length === 16 && to4(a) !== null) a = a.slice(12);
  if (a.length !== m.length) return null;
  return a.map((b, i) => b & m[i]);
}

/** parseCidrInternal(text): { net: { ip, mask, bits, bitLen, addr } } or { error }. */
export function parseCidrInternal(text) {
  const bad = { error: `invalid CIDR address: ${text}` };
  const slash = text.indexOf('/');
  if (slash < 0) return bad;
  const parsed = parseAddr(text.slice(0, slash));
  const maskText = text.slice(slash + 1);
  if (parsed === null || !/^[0-9]+$/.test(maskText)) return bad;
  if (maskText.length > 4) return bad;
  const bits = Number(maskText);
  if (bits > parsed.bitLen) return bad;
  const mask = maskForBits(bits, parsed.bitLen);
  const ip = ipMask(parsed.bytes, mask);
  if (ip === null) return bad;
  return { net: { ip, mask, bits, bitLen: parsed.bitLen, addr: parsed.bytes } };
}

export function formatIPv6(bytes) {
  const groups = [];
  for (let i = 0; i < 16; i += 2) groups.push((bytes[i] << 8) | bytes[i + 1]);
  let bestStart = -1;
  let bestLen = 1;
  for (let i = 0; i < 8; ) {
    if (groups[i] !== 0) {
      i += 1;
      continue;
    }
    let j = i;
    while (j < 8 && groups[j] === 0) j += 1;
    if (j - i > bestLen) {
      bestStart = i;
      bestLen = j - i;
    }
    i = j;
  }
  const hex = groups.map((g) => g.toString(16));
  if (bestStart === -1) return hex.join(':');
  const left = hex.slice(0, bestStart).join(':');
  const right = hex.slice(bestStart + bestLen).join(':');
  return `${left}::${right}`;
}

export function formatIP(bytes) {
  const v4 = to4(bytes);
  if (v4 !== null) return v4.join('.');
  return formatIPv6(bytes);
}

function hexString(bytes) {
  return bytes.map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** networkNumberAndMask(n): Go's trimming to (network bytes, mask bytes) or null. */
export function networkNumberAndMask(net) {
  const v4 = to4(net.ip);
  const ip = v4 === null ? net.ip : v4;
  if (ip.length !== 4 && ip.length !== 16) return null;
  let mask = net.mask;
  if (mask.length === 4) {
    if (ip.length !== 4) return null;
  } else if (mask.length === 16) {
    if (ip.length === 4) mask = mask.slice(12);
  } else return null;
  return { ip, mask };
}

export function ipNetString(net) {
  const nm = networkNumberAndMask(net);
  if (nm === null) return '<nil>';
  const len = maskLength(nm.mask);
  if (len === -1) return `${formatIP(nm.ip)}/${hexString(nm.mask)}`;
  return `${formatIP(nm.ip)}/${len}`;
}

export function netContains(net, target) {
  const nm = networkNumberAndMask(net);
  if (nm === null) return false;
  const t4 = to4(target);
  const ip = t4 === null ? target : t4;
  if (ip.length !== nm.ip.length) return false;
  for (let i = 0; i < ip.length; i += 1) {
    if ((nm.ip[i] & nm.mask[i]) !== (ip[i] & nm.mask[i])) return false;
  }
  return true;
}

export function plainV6Net(net) {
  return net.ip.length === 16 && net.mask.length === 16 && to4(net.ip) === null;
}

export function v6ContainsNet(a, b) {
  const onesA = maskLength(a.mask);
  const onesB = maskLength(b.mask);
  if (onesA > onesB) return false;
  const masked = ipMask(b.ip, a.mask);
  if (masked === null) return false;
  return a.ip.length === masked.length && a.ip.every((byte, i) => byte === masked[i]);
}

export function getLastIp(net) {
  const ones = maskLength(net.mask);
  const bits = net.mask.length * 8;
  if (ones === 0 && maskLength(net.mask) === 0) {
    // still a canonical /0 mask; Go's 0,0 check only fires on a non-standard mask
    if (maskLength(net.mask) === -1) return { error: 'CIDR mask is in non-standard format' };
  }
  if (ones < 0) return { error: 'CIDR mask is in non-standard format' };
  if (ones === bits) return { bytes: net.ip };
  const hostLen = BigInt(bits - ones);
  let value = 0n;
  for (const b of net.ip) value = (value << 8n) | BigInt(b);
  value |= (1n << hostLen) - 1n;
  const out = new Array(bits / 8).fill(0);
  let v = value;
  for (let i = out.length - 1; i >= 0; i -= 1) {
    out[i] = Number(v & 255n);
    v >>= 8n;
  }
  return { bytes: out };
}
