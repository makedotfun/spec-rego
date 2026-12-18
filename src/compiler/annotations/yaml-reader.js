// The reader and the character classes of the YAML scanner. A port of the structure of libyaml as go.yaml.in/yaml/v3
// v3.0.6 (readerc.go, yamlprivateh.go; MIT and Apache-2.0, Copyright (c) 2006-2010 Kirill Simonov, (c) 2011-2019
// Canonical Ltd), which is the YAML OPA v1.23.0 reads a METADATA block with.

/** A YAML failure: the library's message (never compared, only that it fails matters). */
export class YamlError extends Error {}

export const fail = (message) => {
  throw new YamlError(message);
};

// What the reader lets through: tab, line feed, carriage return, printable ASCII, and the Unicode ranges below.
const printable = (c) =>
  c === 0x9 || c === 0xa || c === 0xd || (c >= 0x20 && c <= 0x7e) || c === 0x85 || (c >= 0xa0 && c <= 0xd7ff) ||
  (c >= 0xe000 && c <= 0xfffd) || (c >= 0x10000 && c <= 0x10ffff);

/** The code points of `text` with four NULs after it (the scanner reads that far), or a YamlError for a bad one. */
export function readInput(text) {
  const b = [];
  for (const ch of text) {
    const c = ch.codePointAt(0);
    if (!printable(c)) fail('control characters are not allowed');
    b.push(c);
  }
  b.push(0, 0, 0, 0);
  return b;
}

export const isBreak = (b, i) => b[i] === 0xa || b[i] === 0xd || b[i] === 0x85 || b[i] === 0x2028 || b[i] === 0x2029;
export const isZ = (b, i) => b[i] === 0;
export const isBlank = (b, i) => b[i] === 0x20 || b[i] === 0x9;
export const isBlankZ = (b, i) => isBlank(b, i) || isBreak(b, i) || isZ(b, i);
export const isBreakZ = (b, i) => isBreak(b, i) || isZ(b, i);
export const isDigit = (b, i) => b[i] >= 0x30 && b[i] <= 0x39;
export const isHex = (b, i) => isDigit(b, i) || (b[i] >= 0x41 && b[i] <= 0x46) || (b[i] >= 0x61 && b[i] <= 0x66);
export const isAlpha = (b, i) => isDigit(b, i) || (b[i] >= 0x41 && b[i] <= 0x5a) || (b[i] >= 0x61 && b[i] <= 0x7a) || b[i] === 0x5f || b[i] === 0x2d;

export function hexValue(c) {
  if (c >= 0x61) return c - 0x61 + 10;
  if (c >= 0x41) return c - 0x41 + 10;
  return c - 0x30;
}

/** The UTF-8 bytes of the string `s`. */
export function utf8Encode(s) {
  const out = [];
  for (const ch of s) {
    const cp = ch.codePointAt(0);
    const n = cp < 0x80 ? 0 : cp < 0x800 ? 1 : cp < 0x10000 ? 2 : 3;
    out.push([0, 0xc0, 0xe0, 0xf0][n] | (cp >> (6 * n)));
    for (let j = n - 1; j >= 0; j--) out.push(0x80 | ((cp >> (6 * j)) & 63));
  }
  return out;
}

// The number of continuation bytes the lead byte at bytes[i] asks for, or -1 when it is no lead or the bytes run out.
function sequenceAt(bytes, i) {
  const b = bytes[i];
  if (b < 0x80) return 0;
  const lead = b >= 0xf0 && b <= 0xf4 ? 3 : b >= 0xe0 && b < 0xf0 ? 2 : b >= 0xc2 && b < 0xe0 ? 1 : -1;
  return lead >= 0 && i + lead < bytes.length ? lead : -1;
}

/** The string of the UTF-8 `bytes`; `null` when they are not valid UTF-8 and `strict`, else U+FFFD stands for each bad byte. */
export function utf8Decode(bytes, strict = false) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    const n = sequenceAt(bytes, i);
    let cp = n === 0 ? bytes[i] : n > 0 ? bytes[i] & (0x3f >> n) : -1;
    for (let k = 1; k <= n && cp >= 0; k += 1) cp = (bytes[i + k] & 0xc0) === 0x80 ? (cp << 6) | (bytes[i + k] & 63) : -1;
    const min = [0, 0x80, 0x800, 0x10000][n];
    if (cp < 0 || cp < min || cp > 0x10ffff || (cp >= 0xd800 && cp < 0xe000)) {
      if (strict) return null;
      out += '�';
    } else {
      out += String.fromCodePoint(cp);
      i += n;
    }
  }
  return out;
}

/** Consume the optional comment after a directive or a block scalar header. */
export function finishLine(sc) {
  const { b } = sc;
  while (isBlank(b, sc.pos)) sc.skip();
  if (b[sc.pos] === 0x23) while (!isBreakZ(b, sc.pos)) sc.skip();
  if (!isBreakZ(b, sc.pos)) fail('did not find expected comment or line break');
  if (isBreak(b, sc.pos)) sc.skipLine();
}
