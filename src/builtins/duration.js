// L094-duration: time.parse_duration_ns (Go's time.ParseDuration). Its row is in DESIGN.md "Leaves".
//
// OPA's time.parse_duration_ns(s) parses a duration string using Go's time.ParseDuration and returns the result in
// nanoseconds as a Rego number. Non-string operand is eval_type_error; invalid duration strings are eval_builtin_error
// with Go's exact error message.

import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

const NAME = 'time.parse_duration_ns';
const MAX_INT64 = (1n << 63n) - 1n;
const MIN_INT64_ABS = 1n << 63n;

const UNIT_MAP = new Map([
  ['ns', 1n],
  ['us', 1000n],
  ['\u00b5s', 1000n], // µs (U+00B5)
  ['\u03bcs', 1000n], // μs (U+03BC)
  ['ms', 1_000_000n],
  ['s', 1_000_000_000n],
  ['m', 60_000_000_000n],
  ['h', 3_600_000_000_000n],
]);

function isDigit(c) {
  return c >= '0' && c <= '9';
}

function leadingInt(s) {
  let x = 0n;
  let i = 0;
  for (; i < s.length; i++) {
    const c = s[i];
    if (!isDigit(c)) break;
    if (x > MIN_INT64_ABS / 10n) return { ok: false };
    x = x * 10n + BigInt(c);
    if (x > MIN_INT64_ABS) return { ok: false };
  }
  return { ok: true, v: x, rem: s.slice(i) };
}

function leadingFraction(s) {
  let x = 0n;
  let scale = 1;
  let overflow = false;
  let i = 0;
  for (; i < s.length; i++) {
    const c = s[i];
    if (!isDigit(c)) break;
    if (overflow) continue;
    if (x > MAX_INT64 / 10n) {
      overflow = true;
      continue;
    }
    const y = x * 10n + BigInt(c);
    if (y > MIN_INT64_ABS) {
      overflow = true;
      continue;
    }
    x = y;
    scale *= 10;
  }
  return { f: x, scale, rem: s.slice(i) };
}

function invalid(orig) {
  return builtinError(NAME, `time: invalid duration ${JSON.stringify(orig)}`);
}

function parseDuration(orig) {
  let s = orig;
  let d = 0n;
  let neg = false;

  if (s.length > 0 && (s[0] === '-' || s[0] === '+')) {
    neg = s[0] === '-';
    s = s.slice(1);
  }

  if (s === '0') return 0n;
  if (s === '') throw invalid(orig);

  while (s.length > 0) {
    if (!(s[0] === '.' || isDigit(s[0]))) throw invalid(orig);

    const preLen = s.length;
    const intRes = leadingInt(s);
    if (!intRes.ok) throw invalid(orig);
    let v = intRes.v;
    s = intRes.rem;
    const pre = preLen !== s.length;

    let f = 0n;
    let scale = 1;
    let post = false;
    if (s.length > 0 && s[0] === '.') {
      s = s.slice(1);
      const postLen = s.length;
      const fracRes = leadingFraction(s);
      f = fracRes.f;
      scale = fracRes.scale;
      s = fracRes.rem;
      post = postLen !== s.length;
    }

    if (!pre && !post) throw invalid(orig);

    let i = 0;
    for (; i < s.length; i++) {
      const c = s[i];
      if (c === '.' || isDigit(c)) break;
    }
    if (i === 0) {
      throw builtinError(NAME, `time: missing unit in duration ${JSON.stringify(orig)}`);
    }
    const u = s.slice(0, i);
    s = s.slice(i);

    const unit = UNIT_MAP.get(u);
    if (unit === undefined) {
      throw builtinError(NAME, `time: unknown unit ${JSON.stringify(u)} in duration ${JSON.stringify(orig)}`);
    }

    if (v > MIN_INT64_ABS / unit) throw invalid(orig);
    v *= unit;

    if (f > 0n) {
      v += BigInt(Math.trunc(Number(f) * (Number(unit) / scale)));
      if (v > MIN_INT64_ABS) throw invalid(orig);
    }

    d += v;
    if (d > MIN_INT64_ABS) throw invalid(orig);
  }

  if (neg) return -d;
  if (d > MAX_INT64) throw invalid(orig);
  return d;
}

defineBuiltin(NAME, {
  fn: ([x]) => num(parseDuration(operandOf(NAME, 1, x, 'string'))),
});
