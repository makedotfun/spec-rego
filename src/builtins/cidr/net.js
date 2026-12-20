// L082-cidr, the address arithmetic: Go's net.IP and net.IPNet methods over Uint8Arrays of 4 or 16 bytes. Its row
// is in DESIGN.md "Leaves".
//
// IP.To4 sees an IPv4 address in 4 bytes or in ::ffff:a.b.c.d; IP.Mask narrows a 16-byte address to 4 under a 4-byte
// mask (and a 16-byte mask with 12 leading 0xff bytes to 4 under a 4-byte address); IPNet.Contains compares in
// 4 bytes whenever the network address is IPv4, so an IPv6 network never holds an IPv4 address and the other way
// round; IP.String writes IPv4 dotted and IPv6 in RFC 5952 form (the longest run of two or more zero groups, the
// leftmost on ties, as `::`); IPNet.String adds `/` and the prefix length.

/** IP.To4: the 4 address bytes when `ip` is IPv4 (4 bytes or ::ffff:a.b.c.d), else null. */
export function to4(ip) {
  if (ip.length === 4) return ip;
  if (ip.length !== 16) return null;
  for (let i = 0; i < 10; i++) {
    if (ip[i] !== 0) return null;
  }
  return ip[10] === 0xff && ip[11] === 0xff ? ip.subarray(12, 16) : null;
}

// allOnes: whether the first `n` bytes are 0xff.
function allOnes(bytes, n) {
  for (let i = 0; i < n; i++) {
    if (bytes[i] !== 0xff) return false;
  }
  return true;
}

/** IP.Mask: `ip` under `mask`, or null when their lengths cannot be reconciled. */
export function maskIP(ip, mask) {
  let m = mask;
  let a = ip;
  if (m.length === 16 && a.length === 4 && allOnes(m, 12)) m = m.subarray(12);
  if (m.length === 4 && a.length === 16 && to4(a) !== null) a = a.subarray(12);
  if (a.length !== m.length) return null;
  const out = new Uint8Array(a.length);
  for (let i = 0; i < out.length; i++) out[i] = a[i] & m[i];
  return out;
}

/** IPMask.Size's ones: the prefix length of a canonical mask (-1 when ones follow a zero). */
export function maskOnes(mask) {
  let n = 0;
  for (let i = 0; i < mask.length; i++) {
    let v = mask[i];
    if (v === 0xff) {
      n += 8;
      continue;
    }
    for (; v & 0x80; v = (v << 1) & 0xff) n++;
    if (v !== 0) return -1;
    for (i++; i < mask.length; i++) {
      if (mask[i] !== 0) return -1;
    }
    break;
  }
  return n;
}

// numberAndMask: networkNumberAndMask, the comparable address and mask of a network, or null.
function numberAndMask(net) {
  let nn = to4(net.ip);
  let m = net.mask;
  if (nn === null) {
    nn = net.ip;
    if (nn.length !== 16) return null;
  }
  if (m.length === 4) {
    if (nn.length !== 4) return null;
  } else if (m.length === 16) {
    if (nn.length === 4) m = m.subarray(12);
  } else {
    return null;
  }
  return { nn, m };
}

/** IPNet.Contains: whether `ip` (4 or 16 bytes) lies in the network `{ ip, mask }`. */
export function netContains(net, ip) {
  const pair = numberAndMask(net);
  if (pair === null) return false;
  const x = to4(ip) ?? ip;
  if (x.length !== pair.nn.length) return false;
  for (let i = 0; i < x.length; i++) {
    if ((pair.nn[i] & pair.m[i]) !== (x[i] & pair.m[i])) return false;
  }
  return true;
}

/** The last address of a network whose ip and mask have one length: ip | ~mask. */
export function lastIP(net) {
  const out = new Uint8Array(net.ip.length);
  for (let i = 0; i < out.length; i++) out[i] = net.ip[i] | (~net.mask[i] & 0xff);
  return out;
}

/** incIP: the next address, in place, wrapping at the top. */
export function incIP(ip) {
  for (let j = ip.length - 1; j >= 0; j--) {
    ip[j] = (ip[j] + 1) & 0xff;
    if (ip[j] > 0) break;
  }
}

// ipv6Text: netip's string6, the RFC 5952 form of 16 bytes.
function ipv6Text(ip) {
  const groups = [];
  for (let i = 0; i < 16; i += 2) groups.push((ip[i] << 8) | ip[i + 1]);
  let zeroStart = -1;
  let zeroEnd = -1;
  for (let i = 0; i < 8; i++) {
    let j = i;
    while (j < 8 && groups[j] === 0) j++;
    if (j - i >= 2 && j - i > zeroEnd - zeroStart) {
      zeroStart = i;
      zeroEnd = j;
    }
  }
  let out = '';
  for (let i = 0; i < 8; i++) {
    if (i === zeroStart) {
      out += '::';
      i = zeroEnd;
      if (i >= 8) break;
    } else if (i > 0) {
      out += ':';
    }
    out += groups[i].toString(16);
  }
  return out;
}

/** IP.String: dotted for an IPv4 address (4 bytes or ::ffff:a.b.c.d), RFC 5952 for IPv6. */
export function ipText(ip) {
  const v4 = to4(ip);
  if (v4 !== null) return Array.from(v4).join('.');
  return ip.length === 16 ? ipv6Text(ip) : '<nil>';
}

/** IPNet.String: the address and prefix length of a network, `a.b.c.d/n` or `x::y/n`. */
export function netText(net) {
  const pair = numberAndMask(net);
  if (pair === null) return '<nil>';
  return `${ipText(pair.nn)}/${maskOnes(pair.m)}`;
}
