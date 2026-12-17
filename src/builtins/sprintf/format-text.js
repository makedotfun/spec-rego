// The text formatting of Go's fmt for sprintf (fmt/format.go, fmt/print.go: pad, truncateString, fmtString, fmtSx,
// fmtQ) plus the argument type names. Open Policy Agent's sprintf hands converted arguments to Go's fmt.Sprintf;
// this leaf reproduces those answers.

import { canBackquote, quoteString } from './quote.js';

export const HEX_LOWER = '0123456789abcdefx';
export const HEX_UPPER = '0123456789ABCDEFX';

/** The type name Go's reflect prints for an argument. */
export function typeStringOf(arg) {
  switch (arg.kind) {
    case 'string':
      return 'string';
    case 'int':
      return 'int64';
    case 'float':
      return 'float64';
    default:
      return '*big.Int';
  }
}

export function runeCount(text) {
  return Array.from(text).length;
}

export function writePadding(p, n) {
  if (n <= 0) return;
  const ch = p.zero && !p.minus ? '0' : ' ';
  p.buf += ch.repeat(n);
}

export function pad(p, text) {
  if (!p.widPresent || p.wid === 0) {
    p.buf += text;
    return;
  }
  const width = p.wid - runeCount(text);
  if (!p.minus) {
    writePadding(p, width);
    p.buf += text;
  } else {
    p.buf += text;
    writePadding(p, width);
  }
}

export function truncateString(p, s) {
  if (!p.precPresent) return s;
  let n = p.prec;
  let out = '';
  for (const ch of s) {
    n -= 1;
    if (n < 0) break;
    out += ch;
  }
  return out;
}

/** fmtString: %s, %x, %X, %q and %v on a string argument. */
export function fmtString(p, v, verb) {
  switch (verb) {
    case 'v':
      if (p.sharpV) fmtQ(p, v);
      else fmtS(p, v);
      break;
    case 's':
      fmtS(p, v);
      break;
    case 'x':
      fmtSx(p, v, HEX_LOWER);
      break;
    case 'X':
      fmtSx(p, v, HEX_UPPER);
      break;
    case 'q':
      fmtQ(p, v);
      break;
    default:
      p.badVerb(verb);
  }
}

function fmtS(p, v) {
  pad(p, truncateString(p, v));
}

function fmtQ(p, v) {
  const s = truncateString(p, v);
  if (p.sharp && canBackquote(s)) {
    pad(p, `\`${s}\``);
    return;
  }
  pad(p, p.plus ? quoteString(s, true) : quoteString(s, false));
}

function utf8Bytes(s) {
  const out = [];
  let at = 0;
  while (at < s.length) {
    const raw = s.codePointAt(at);
    at += raw > 0xffff ? 2 : 1;
    const cp = raw >= 0xd800 && raw <= 0xdfff ? 0xfffd : raw;
    if (cp < 0x80) {
      out.push(cp);
    } else if (cp < 0x800) {
      out.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    } else if (cp < 0x10000) {
      out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    } else {
      out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    }
  }
  return out;
}

/** fmtSx: the hex encoding of the string's UTF-8 bytes, as fmtSbx does it. */
function fmtSx(p, s, digits) {
  const bytes = utf8Bytes(s);
  let length = bytes.length;
  if (p.precPresent && p.prec < length) length = p.prec;
  let width = 2 * length;
  if (width > 0) {
    if (p.space) {
      if (p.sharp) width *= 2;
      width += length - 1;
    } else if (p.sharp) width += 2;
  } else {
    if (p.widPresent) writePadding(p, p.wid);
    return;
  }
  if (p.widPresent && p.wid > width && !p.minus) writePadding(p, p.wid - width);
  let out = '';
  if (p.sharp) out += `0${digits[16]}`;
  for (let i = 0; i < length; i += 1) {
    if (p.space && i > 0) {
      out += ' ';
      if (p.sharp) out += `0${digits[16]}`;
    }
    const c = bytes[i];
    out += digits[c >> 4] + digits[c & 0xf];
  }
  p.buf += out;
  if (p.widPresent && p.wid > width && p.minus) writePadding(p, p.wid - width);
}
