// Shared IP/CIDR parsing and formatting for the G06-cidr-sets group (L084-cidr-expand, L085-cidr-merge),
// following Go's net.ParseIP / net.ParseCIDR and net.IP.String, which OPA's net builtins use. The parent
// leaf L082-cidr exports parseCIDR/parseIP for its children, but a claim group lands whole and its cases
// must pass on the group's own files, so the parsing lives here rather than behind L082's stub.
//
// An address is {version: 4|6, addr: BigInt, bits: 32|128}; a prefix adds `prefix` (0..bits). An
// IPv4-mapped IPv6 address (::ffff:a.b.c.d) parses as version 6 with `mapped: true`; callers decide
// whether to normalise it to IPv4 (net.cidr_merge does when the prefix is at least 96).

const V4_PART = /^(0|[1-9][0-9]{0,2})$/;
const HEX_GROUP = /^[0-9a-fA-F]{1,4}$/;
const PREFIX_TEXT = /^[0-9]+$/;

/** The 32-bit value of a dotted-quad text (Go rejects leading zeros), or null. */
export function parseIPv4(text) {
  const parts = text.split('.');
  if (parts.length !== 4) return null;
  let addr = 0n;
  for (const part of parts) {
    if (!V4_PART.test(part) || Number(part) > 255) return null;
    addr = (addr << 8n) | BigInt(part);
  }
  return addr;
}

// The eight 16-bit groups of an IPv6 text (with at most one "::" and an optional dotted-quad tail),
// or null. Go's ParseIP rejects a zone ("%eth0"); so does this.
function parseIPv6Groups(text) {
  if (text.includes('%')) return null;
  let body = text;
  let tail = [];
  if (body.includes('.')) {
    const cut = body.lastIndexOf(':');
    if (cut < 0) return null;
    const v4 = parseIPv4(body.slice(cut + 1));
    if (v4 === null) return null;
    tail = [Number(v4 >> 16n), Number(v4 & 0xffffn)];
    body = body.slice(0, cut);
    if (body.endsWith(':')) body += ':';
  }
  const halves = body.split('::');
  if (halves.length > 2) return null;
  const side = (s) => {
    if (s === '') return [];
    const groups = s.split(':');
    return groups.every((g) => HEX_GROUP.test(g)) ? groups.map((g) => parseInt(g, 16)) : null;
  };
  const left = side(halves[0]);
  const right = halves.length === 2 ? side(halves[1]) : [];
  if (left === null || right === null) return null;
  const known = left.length + right.length + tail.length;
  if (halves.length === 1) return known === 8 ? [...left, ...tail] : null;
  if (known >= 8) return null;
  return [...left, ...Array(8 - known).fill(0), ...right, ...tail];
}

/** The address of an IP text ({version, addr, bits, mapped}), or null when Go's ParseIP would refuse it. */
export function parseIP(text) {
  if (!text.includes(':')) {
    const addr = parseIPv4(text);
    return addr === null ? null : { version: 4, addr, bits: 32, mapped: false };
  }
  const groups = parseIPv6Groups(text);
  if (groups === null) return null;
  let addr = 0n;
  for (const g of groups) addr = (addr << 16n) | BigInt(g);
  const mapped = groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff;
  return { version: 6, addr, bits: 128, mapped };
}

/** The prefix of a CIDR text ({version, addr, bits, mapped, prefix}, addr unmasked), or null. */
export function parseCIDR(text) {
  const cut = text.lastIndexOf('/');
  if (cut < 0) return null;
  const ip = parseIP(text.slice(0, cut));
  const mask = text.slice(cut + 1);
  if (ip === null || !PREFIX_TEXT.test(mask)) return null;
  const prefix = Number(mask);
  if (prefix > ip.bits) return null;
  return { ...ip, prefix };
}

/** `addr` with the bits below `prefix` (of `bits`) cleared. */
export function masked(addr, bits, prefix) {
  const host = BigInt(bits - prefix);
  return host === 0n ? addr : (addr >> host) << host;
}

function formatIPv4(addr) {
  return [24n, 16n, 8n, 0n].map((s) => String((addr >> s) & 0xffn)).join('.');
}

// Go's net.IP.String for a 16-byte address: an IPv4-mapped address prints as the dotted quad, otherwise
// lowercase hex groups with the longest run of two or more zero groups compressed to "::" (first such run).
function formatIPv6(addr) {
  if ((addr >> 32n) === 0xffffn) return formatIPv4(addr & 0xffffffffn);
  const groups = [];
  for (let i = 7; i >= 0; i -= 1) groups.push(Number((addr >> BigInt(i * 16)) & 0xffffn));
  let best = -1;
  let bestLen = 0;
  for (let i = 0; i < 8;) {
    if (groups[i] !== 0) { i += 1; continue; }
    let j = i;
    while (j < 8 && groups[j] === 0) j += 1;
    if (j - i > bestLen) { best = i; bestLen = j - i; }
    i = j;
  }
  const hex = groups.map((g) => g.toString(16));
  if (bestLen < 2) return hex.join(':');
  return `${hex.slice(0, best).join(':')}::${hex.slice(best + bestLen).join(':')}`;
}

/** Go's net.IP.String of the address `addr` in `version` (4 or 6). */
export function formatIP(version, addr) {
  return version === 4 ? formatIPv4(addr) : formatIPv6(addr);
}
