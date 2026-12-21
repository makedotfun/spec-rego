// L070-base64-hex: base64.encode, .decode, .is_valid, base64url.encode, .encode_no_pad, .decode, hex.encode, .decode
// (UTF-8 bytes in strings). Its row is in DESIGN.md "Leaves".
//
// Matches OPA v1.23.0 (v1/topdown/base64.go): the eight builtins are Go's encoding/base64 and encoding/hex over the
// UTF-8 bytes of a Rego string. A decode that Go rejects leaves the call undefined (never an error); a non-string
// operand is OPA's operand type error. The bytes read back as text are UTF-8 decoded with every byte that starts no
// well-formed sequence read as U+FFFD, as Go's string of those bytes reads in Rego.

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

const REPLACEMENT = String.fromCodePoint(0xfffd);
const STD = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const HEX = '0123456789abcdef';

// The UTF-8 bytes of a string, a lone surrogate written as U+FFFD (no Go string holds one).
function utf8Of(s) {
  const out = [];
  for (const ch of s) {
    let cp = ch.codePointAt(0);
    if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
    const n = cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
    const tail = [];
    for (let k = 1; k < n; k += 1) {
      tail.unshift(0x80 | (cp & 63));
      cp >>= 6;
    }
    out.push(n === 1 ? cp : ((0xff00 >> n) & 0xff) | cp, ...tail);
  }
  return out;
}

// The text of UTF-8 bytes, each byte that starts no well-formed sequence read as U+FFFD (Go's utf8.DecodeRune).
function textOf(bytes) {
  let out = '';
  let i = 0;
  while (i < bytes.length) {
    const b = bytes[i];
    const n = b < 0x80 ? 1 : b >= 0xc2 && b < 0xe0 ? 2 : b >= 0xe0 && b < 0xf0 ? 3 : b >= 0xf0 && b < 0xf5 ? 4 : 0;
    const tail = bytes.slice(i + 1, i + n);
    if (n === 0 || tail.length < n - 1 || tail.some((t) => (t & 0xc0) !== 0x80)) {
      out += REPLACEMENT;
      i += 1;
      continue;
    }
    const cp = n === 1 ? b : tail.reduce((acc, t) => (acc << 6) | (t & 63), b & (0xff >> (n + 1)));
    const ok = (n === 2 || cp >= [0, 0, 0, 0x800, 0x10000][n]) && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff);
    out += ok ? String.fromCodePoint(cp) : REPLACEMENT;
    i += ok ? n : 1;
  }
  return out;
}

// The six-bit groups of `bytes` in `alphabet`, padded with '=' to a multiple of four when `pad`.
function encodeBytes(bytes, alphabet, pad) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const left = bytes.length - i;
    out += alphabet[b0 >> 2] + alphabet[((b0 & 3) << 4) | (b1 >> 4)];
    out += left > 1 ? alphabet[((b1 & 15) << 2) | (b2 >> 6)] : '=';
    out += left > 2 ? alphabet[b2 & 63] : '=';
  }
  return pad ? out : out.replace(/=+$/, '');
}

// The bytes of base64 `text` in `alphabet`, or the eval_builtin_error Go's decoder raises: with `pad`, the text must
// be a whole number of four-character quanta whose padding is the one the length leaves; without it, raw encoding, no
// padding and a length of one past a quantum is refused. An error names the byte of the input it fails at, counted in
// `text` itself, newlines included, as Go's CorruptInputError does.
function decodeOrThrow(name, text, alphabet, pad) {
  const bytes = [];
  let buf = 0;
  let bits = 0;
  let quantum = 0;
  let pads = 0;
  let quantumStart = 0;
  const corrupt = (i) => builtinError(name, `illegal base64 data at input byte ${i}`);
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '\n' || ch === '\r') continue;
    if (ch === '=') {
      if (!pad || quantum + pads < 2 || quantum + pads > 3) throw corrupt(i);
      pads += 1;
      continue;
    }
    if (pads > 0) throw corrupt(i);
    const v = alphabet.indexOf(ch);
    if (v < 0) throw corrupt(i);
    if (quantum === 0) quantumStart = i;
    buf = ((buf << 6) | v) & 0xffffff;
    bits += 6;
    quantum += 1;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buf >> bits) & 0xff);
    }
    if (quantum === 4) {
      quantum = 0;
      bits = 0;
      buf = 0;
      pads = 0;
    }
  }
  if (quantum === 1 || (quantum > 0 && pads === 0 && pad)) throw corrupt(quantumStart);
  return bytes;
}


// The bytes of base64 `text` in `alphabet`, or null where Go's decoder answers an error; base64url.decode reports for
// itself, so it reads this one and never throws.
function decodeBytes(text, alphabet, pad) {
  try {
    return decodeOrThrow('decode', text, alphabet, pad);
  } catch {
    return null;
  }
}

function encodeBuiltin(name, alphabet, pad) {
  return ([raw]) => encodeBytes(utf8Of(operandOf(name, 1, raw, 'string')), alphabet, pad);
}

function decodeBuiltin(name, alphabet, pad) {
  return ([raw]) => textOf(decodeOrThrow(name, operandOf(name, 1, raw, 'string'), alphabet, pad));
}

function isValidBuiltin(name, alphabet, pad) {
  return ([raw]) => {
    try {
      decodeOrThrow(name, operandOf(name, 1, raw, 'string'), alphabet, pad);
      return true;
    } catch {
      return false;
    }
  };
}

const HEX_VALUE = new Map([...HEX].map((c, i) => [c, i]));

// Go's %q of the byte read as a rune: the character itself when it is printable, its code otherwise.
const hexRune = (byte) => {
  const body = byte >= 0x20 && byte !== 0x7f ? String.fromCodePoint(byte) : `\\u${byte.toString(16).padStart(4, '0')}`;
  return `U+${byte.toString(16).toUpperCase().padStart(4, '0')} '${body}'`;
};

// The bytes of hex `text`, or the eval_builtin_error Go's hex.DecodeString raises: a character that is no hex digit
// (either case) as it is read, then an odd length left at the end.
function decodeHexOrThrow(name, text) {
  const src = utf8Of(text);
  const bytes = [];
  for (let i = 0; i < src.length; i += 2) {
    const hi = HEX_VALUE.get(String.fromCharCode(src[i]).toLowerCase());
    if (hi === undefined) throw builtinError(name, `encoding/hex: invalid byte: ${hexRune(src[i])}`);
    if (i + 1 >= src.length) throw builtinError(name, 'encoding/hex: odd length hex string');
    const lo = HEX_VALUE.get(String.fromCharCode(src[i + 1]).toLowerCase());
    if (lo === undefined) throw builtinError(name, `encoding/hex: invalid byte: ${hexRune(src[i + 1])}`);
    bytes.push((hi << 4) | lo);
  }
  return bytes;
}

defineBuiltin('base64.encode', { fn: encodeBuiltin('base64.encode', STD, true) });
defineBuiltin('base64.decode', { fn: decodeBuiltin('base64.decode', STD, true) });
defineBuiltin('base64.is_valid', { fn: isValidBuiltin('base64.is_valid', STD, true) });
defineBuiltin('base64url.encode', { fn: encodeBuiltin('base64url.encode', URL, true) });
defineBuiltin('base64url.encode_no_pad', { fn: encodeBuiltin('base64url.encode_no_pad', URL, false) });
defineBuiltin('base64url.decode', {
  fn: ([raw]) => {
    const s = operandOf('base64url.decode', 1, raw, 'string');
    if (!s.includes('=') && s.length % 4 === 1) throw builtinError('base64url.decode', `illegal base64url string: ${s}`);
    const bytes = decodeBytes(s, URL, true) ?? decodeBytes(s, URL, false);
    if (bytes !== null) return textOf(bytes);
    // A length one past a quantum, with no padding and every character in the alphabet, is the one failure OPA names
    // with the whole string; every other one is the padded decoder's own byte.
    if (!s.includes('=') && s.length % 4 === 1) throw builtinError('base64url.decode', `illegal base64url string: ${s}`);
    return textOf(decodeOrThrow('base64url.decode', s, URL, true));
  },
});

defineBuiltin('hex.encode', {
  fn: ([raw]) => utf8Of(operandOf('hex.encode', 1, raw, 'string')).map((b) => HEX[b >> 4] + HEX[b & 15]).join(''),
});
defineBuiltin('hex.decode', {
  fn: ([raw]) => textOf(decodeHexOrThrow('hex.decode', operandOf('hex.decode', 1, raw, 'string'))),
});

/** base64UrlDecode(text): the bytes of the base64url `text`, padded or not, or null. */
export function base64UrlDecode(text) {
  try {
    return decodeOrThrow('base64url.decode', text, URL, true);
  } catch {
    try {
      return decodeOrThrow('base64url.decode', text, URL, false);
    } catch {
      return null;
    }
  }
}
