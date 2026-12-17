// L094-duration: time.parse_duration_ns (Go's time.ParseDuration). Its row is in DESIGN.md "Leaves".
//
// OPA's v1/topdown/time.go (builtinParseDurationNanos, parseExtendedDuration, rewriteDuration)
// with Go's time.ParseDuration and OPA's durationparser: a duration without d, w or y is read
// by Go's parser directly; one with any of those letters is first split into number+unit
// segments by the PEG grammar, each d/w/y segment is rewritten to its hours
// (d=24, w=168, y=8760) as a float64 fixed decimal, and Go's parser reads the rewrite. Errors
// match Go's parseDurationError ("time: invalid duration \"...\"", missing/unknown unit) and,
// for extended inputs, the rewrite's error with the original quoted instead.

import { num } from '../core/number.js';
import { builtinError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { quote } from '../core/text.js';
import { isString } from '../core/value.js';

const BIG63 = 1n << 63n;
const MAX63 = BIG63 - 1n;
const HEX = '0123456789abcdef';
const UNITS = new Map([
  ['ns', 1n],
  ['us', 1000n],
  ['µs', 1000n],
  ['μs', 1000n],
  ['ms', 1000000n],
  ['s', 1000000000n],
  ['m', 60000000000n],
  ['h', 3600000000000n],
]);
const COEFF = new Map([['d', 24], ['w', 168], ['y', 8760]]);
const DECIMAL = /^(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)$/;

function pushUtf8(out, raw) {
  const cp = raw >= 0xd800 && raw <= 0xdfff ? 0xfffd : raw;
  if (cp < 0x80) out.push(cp);
  else if (cp < 0x800) out.push(0xc0 | (cp >> 6), 0x80 | (cp & 63));
  else if (cp < 0x10000) out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
  else out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
}

function utf8(text) {
  const out = [];
  for (const ch of text) pushUtf8(out, ch.codePointAt(0));
  return out;
}

// Go time's own quote: bytes below space or at/above 0x80 as \xNN.
function timeQuote(text) {
  let out = '"';
  for (const b of utf8(text)) {
    if (b >= 0x80 || b < 0x20) {
      out += `\\x${HEX[b >> 4]}${HEX[b & 15]}`;
    } else if (b === 34 || b === 92) {
      out += `\\${String.fromCharCode(b)}`;
    } else {
      out += String.fromCharCode(b);
    }
  }
  return `${out}"`;
}

class DurationError extends Error {}

function durError(message, orig) {
  throw new DurationError(`time: ${message} ${timeQuote(orig)}`);
}

function leadingInt(s) {
  let x = 0n;
  let i = 0;
  for (; i < s.length; i += 1) {
    const c = s.charCodeAt(i);
    if (c < 48 || c > 57) break;
    if (x > BIG63 / 10n) return { err: true };
    x = x * 10n + BigInt(c - 48);
    if (x > BIG63) return { err: true };
  }
  return { x, rest: s.slice(i) };
}

function leadingFraction(s) {
  let x = 0n;
  let scale = 1;
  let overflow = false;
  let i = 0;
  for (; i < s.length; i += 1) {
    const c = s.charCodeAt(i);
    if (c < 48 || c > 57) break;
    if (overflow) continue;
    if (x > MAX63 / 10n) {
      overflow = true;
      continue;
    }
    const y = x * 10n + BigInt(c - 48);
    if (y > BIG63) {
      overflow = true;
      continue;
    }
    x = y;
    scale *= 10;
  }
  return { x, scale, rest: s.slice(i) };
}

function numberPart(s, orig) {
  const first = s[0];
  if (first !== '.' && (first < '0' || first > '9')) durError('invalid duration', orig);
  const intPart = leadingInt(s);
  if (intPart.err) durError('invalid duration', orig);
  const pre = intPart.rest !== s;
  let rest = intPart.rest;
  let frac = 0n;
  let scale = 1;
  let post = false;
  if (rest !== '' && rest[0] === '.') {
    const after = rest.slice(1);
    const f = leadingFraction(after);
    frac = f.x;
    scale = f.scale;
    post = f.rest !== after;
    rest = f.rest;
  }
  if (!pre && !post) durError('invalid duration', orig);
  return { v: intPart.x, frac, scale, rest };
}

function unitOf(s, orig) {
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === '.' || (c >= '0' && c <= '9')) break;
    i += 1;
  }
  if (i === 0) durError('missing unit in duration', orig);
  const unitText = s.slice(0, i);
  const unit = UNITS.get(unitText);
  if (unit === undefined) durError(`unknown unit ${timeQuote(unitText)} in duration`, orig);
  return { unit, rest: s.slice(i) };
}

function scaledValue(unit, v, frac, scale, orig) {
  if (v > BIG63 / unit) durError('invalid duration', orig);
  let value = v * unit;
  if (frac > 0n) {
    value += BigInt(Math.trunc(Number(frac) * (Number(unit) / scale)));
    if (value > BIG63) durError('invalid duration', orig);
  }
  return value;
}

function parseGoDuration(orig) {
  let s = orig;
  let neg = false;
  if (s.length > 0 && (s[0] === '-' || s[0] === '+')) {
    neg = s[0] === '-';
    s = s.slice(1);
  }
  if (s === '0') return 0n;
  if (s === '') durError('invalid duration', orig);
  let total = 0n;
  while (s !== '') {
    const numPart = numberPart(s, orig);
    const u = unitOf(numPart.rest, orig);
    total += scaledValue(u.unit, numPart.v, numPart.frac, numPart.scale, orig);
    if (total > BIG63) durError('invalid duration', orig);
    s = u.rest;
  }
  if (neg) return -total;
  if (total > MAX63) durError('invalid duration', orig);
  return total;
}

function expandExponent(str) {
  const neg = str.startsWith('-');
  const body = neg ? str.slice(1) : str;
  const at = body.indexOf('e');
  if (at < 0) return str;
  const mant = body.slice(0, at);
  const exp = Number(body.slice(at + 1));
  const dot = mant.indexOf('.');
  const intPart = dot < 0 ? mant : mant.slice(0, dot);
  const fracPart = dot < 0 ? '' : mant.slice(dot + 1);
  const digits = intPart + fracPart;
  const point = intPart.length + exp;
  let out;
  if (point <= 0) out = `0.${'0'.repeat(-point)}${digits}`;
  else if (point >= digits.length) out = digits + '0'.repeat(point - digits.length);
  else out = `${digits.slice(0, point)}.${digits.slice(point)}`;
  return neg ? `-${out}` : out;
}

function parseFloatText(digits) {
  if (!DECIMAL.test(digits)) return null;
  const v = Number(digits);
  if (!Number.isFinite(v)) return null;
  return v;
}

function rewriteSegment(seg) {
  const coeff = COEFF.get(seg.unit);
  if (coeff === undefined) return seg.digits + seg.unit;
  const val = parseFloatText(seg.digits);
  if (val === null) return null;
  return `${expandExponent((val * coeff).toString())}h`;
}

function unitAt(text, pos) {
  for (const u of ['ms', 'us', '\u00b5s', 'ns']) {
    if (text.startsWith(u, pos)) return u;
  }
  if (text[pos] >= 'a' && text[pos] <= 'z') return text[pos];
  return null;
}

function parseExtended(orig) {
  let pos = 0;
  let sign = '';
  if (orig[pos] === '-' || orig[pos] === '+') {
    sign = orig[pos];
    pos += 1;
  }
  const parts = [];
  let failed = false;
  while (pos < orig.length) {
    const start = pos;
    while (pos < orig.length) {
      const c = orig.charCodeAt(pos);
      if ((c >= 48 && c <= 57) || c === 46) pos += 1;
      else break;
    }
    if (pos === start) {
      failed = true;
      break;
    }
    const digits = orig.slice(start, pos);
    const unit = unitAt(orig, pos);
    if (unit === null) {
      failed = true;
      break;
    }
    pos += unit.length;
    parts.push({ digits, unit });
  }
  if (failed || pos !== orig.length || parts.length === 0) {
    return { error: `time: invalid duration ${quote(orig)}` };
  }
  const rewrittenParts = [];
  for (const seg of parts) {
    const text = rewriteSegment(seg);
    if (text === null) return { error: `time: invalid duration ${quote(orig)}` };
    rewrittenParts.push(text);
  }
  const rewritten = sign + rewrittenParts.join('');
  try {
    return { ns: parseGoDuration(rewritten) };
  } catch (err) {
    if (!(err instanceof DurationError)) throw err;
    const msg = err.message;
    const cut = msg.lastIndexOf(' ');
    const head = cut >= 0 ? msg.slice(0, cut) : msg;
    return { error: `${head} ${quote(orig)}` };
  }
}

function hasExtended(text) {
  for (const ch of text) if (ch === 'd' || ch === 'w' || ch === 'y') return true;
  return false;
}

defineBuiltin('time.parse_duration_ns', {
  fn: ([value]) => {
    const name = 'time.parse_duration_ns';
    if (!isString(value)) throw operandTypeError(name, 1, value, 'string');
    let result;
    if (hasExtended(value)) result = parseExtended(value);
    else {
      try {
        result = { ns: parseGoDuration(value) };
      } catch (err) {
        if (!(err instanceof DurationError)) throw err;
        result = { error: err.message };
      }
    }
    if (result.error !== undefined) throw builtinError(name, result.error);
    return num(result.ns.toString());
  },
});
