// Pure-JS UTF-8 codec and Go `strings.NewReplacer`-compatible byte trie for L060-replace-substring.

function pushCodePointUtf8(out, cp) {
  const safe = cp >= 0xd800 && cp <= 0xdfff ? 0xfffd : cp;
  if (safe <= 0x7f) {
    out.push(safe);
  } else if (safe <= 0x7ff) {
    out.push(0xc0 | (safe >> 6), 0x80 | (safe & 0x3f));
  } else if (safe <= 0xffff) {
    out.push(0xe0 | (safe >> 12), 0x80 | ((safe >> 6) & 0x3f), 0x80 | (safe & 0x3f));
  } else {
    out.push(
      0xf0 | (safe >> 18),
      0x80 | ((safe >> 12) & 0x3f),
      0x80 | ((safe >> 6) & 0x3f),
      0x80 | (safe & 0x3f),
    );
  }
}

export function encodeUtf8(str) {
  const out = [];
  for (let i = 0; i < str.length;) {
    const cp = str.codePointAt(i);
    pushCodePointUtf8(out, cp);
    i += cp > 0xffff ? 2 : 1;
  }
  return out;
}

const isCont = (b) => b >= 0x80 && b <= 0xbf;

const hasCont = (bytes, start, count) => {
  if (start + count > bytes.length) return false;
  for (let k = 1; k < count; k += 1) {
    if (!isCont(bytes[start + k])) return false;
  }
  return true;
};

function decodeThreeByte(bytes, i, b0) {
  if (!hasCont(bytes, i, 3)) return ['\ufffd', 1];
  const cp = ((b0 & 0x0f) << 12) | ((bytes[i + 1] & 0x3f) << 6) | (bytes[i + 2] & 0x3f);
  return cp >= 0x800 && (cp < 0xd800 || cp > 0xdfff) ? [String.fromCharCode(cp), 3] : ['\ufffd', 1];
}

function decodeFourByte(bytes, i, b0) {
  if (!hasCont(bytes, i, 4)) return ['\ufffd', 1];
  const cp = ((b0 & 0x07) << 18) | ((bytes[i + 1] & 0x3f) << 12) | ((bytes[i + 2] & 0x3f) << 6) | (bytes[i + 3] & 0x3f);
  return cp >= 0x10000 && cp <= 0x10ffff ? [String.fromCodePoint(cp), 4] : ['\ufffd', 1];
}

function decodeMultiByte(bytes, i, b0) {
  if (b0 >= 0xc2 && b0 <= 0xdf && hasCont(bytes, i, 2)) {
    return [String.fromCharCode(((b0 & 0x1f) << 6) | (bytes[i + 1] & 0x3f)), 2];
  }
  if (b0 >= 0xe0 && b0 <= 0xef) return decodeThreeByte(bytes, i, b0);
  if (b0 >= 0xf0 && b0 <= 0xf4) return decodeFourByte(bytes, i, b0);
  return ['\ufffd', 1];
}

export function decodeUtf8(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length;) {
    const b0 = bytes[i];
    if (b0 < 0x80) {
      out += String.fromCharCode(b0);
      i += 1;
    } else {
      const [ch, step] = decodeMultiByte(bytes, i, b0);
      out += ch;
      i += step;
    }
  }
  return out;
}

function compareBytes(a, b) {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i += 1) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return a.length - b.length;
}

function insertTrie(root, keyBytes, valBytes) {
  let cur = root;
  for (const b of keyBytes) {
    let next = cur.next.get(b);
    if (next === undefined) {
      next = { val: null, next: new Map() };
      cur.next.set(b, next);
    }
    cur = next;
  }
  if (cur.val === null) cur.val = valBytes;
}

function matchPrefix(root, bytes, start) {
  let cur = root;
  for (let j = start; j < bytes.length; j += 1) {
    cur = cur.next.get(bytes[j]);
    if (cur === undefined) return null;
    if (cur.val !== null) return [cur.val, j - start + 1];
  }
  return null;
}

export function replaceByTrie(str, stringPairs) {
  const sorted = stringPairs
    .map(([k, v]) => [encodeUtf8(k), encodeUtf8(v)])
    .sort((a, b) => compareBytes(a[0], b[0]));
  let emptyVal = null;
  const root = { val: null, next: new Map() };
  for (const [k, v] of sorted) {
    if (k.length === 0) emptyVal ??= v;
    else insertTrie(root, k, v);
  }
  const bytes = encodeUtf8(str);
  const out = [];
  for (let i = 0; ;) {
    if (emptyVal !== null) for (const b of emptyVal) out.push(b);
    if (i >= bytes.length) break;
    const hit = matchPrefix(root, bytes, i);
    if (hit !== null) {
      for (const b of hit[0]) out.push(b);
      i += hit[1];
    } else {
      out.push(bytes[i]);
      i += 1;
    }
  }
  return decodeUtf8(out);
}
