// L094-duration: time.parse_duration_ns (Go's time.ParseDuration). Its row is in DESIGN.md "Leaves".
//
// OPA's time.parse_duration_ns parses a duration string to nanoseconds as Go's time.ParseDuration does, with
// OPA's three extra units: d is 24h, w is 7d and y is 365d. The grammar is an optional sign and one or more
// `<decimal><unit>` pieces (ns, us, µs U+00B5, μs U+03BC, ms, s, m, h, d, w, y); the fraction may stand alone
// (".5s") and a bare signed "0" needs no unit. The result is an int64 count of nanoseconds: a piece or a sum
// past that range is refused, as are an empty string, a missing unit and an unknown unit, each with Go's own
// message under eval_builtin_error; strict mode raises it, non-strict mode leaves the call undefined
// (DESIGN.md "Builtin errors"). The arithmetic follows Go's: the integer part is exact and checked against
// the unit before it multiplies, the fraction is a float64 scaled by the unit and truncated, so a value Go
// rounds one way is rounded the same way here. A non-string operand is eval_type_error.

import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { quote } from '../core/text.js';

const NAME = 'time.parse_duration_ns';
const MAX = (1n << 63n) - 1n;
const UNITS = new Map([
  ['ns', 1n], ['us', 1000n], ['µs', 1000n], ['μs', 1000n], ['ms', 1000000n],
  ['s', 1000000000n], ['m', 60000000000n], ['h', 3600000000000n],
  ['d', 86400000000000n], ['w', 604800000000000n], ['y', 31536000000000000n],
]);

const invalid = (orig) => builtinError(NAME, `time: invalid duration ${quote(orig)}`);
const isDigit = (ch) => ch >= '0' && ch <= '9';

// One `<decimal><unit>` piece at `at` in `s`: {value, next}, the piece's nanoseconds and where it ends.
function piece(s, at, orig) {
  let i = at;
  if (!isDigit(s[i]) && s[i] !== '.') throw invalid(orig);
  let whole = 0n;
  let pre = false;
  while (i < s.length && isDigit(s[i])) {
    whole = whole * 10n + BigInt(s.charCodeAt(i) - 48);
    if (whole > MAX) throw invalid(orig);
    i += 1;
    pre = true;
  }
  let fraction = 0;
  let post = false;
  if (s[i] === '.') {
    i += 1;
    let scale = 1;
    while (i < s.length && isDigit(s[i])) {
      fraction = fraction * 10 + (s.charCodeAt(i) - 48);
      scale *= 10;
      i += 1;
      post = true;
    }
    fraction /= scale;
  }
  if (!pre && !post) throw invalid(orig);
  let j = i;
  while (j < s.length && !isDigit(s[j]) && s[j] !== '.') j += 1;
  if (j === i) throw builtinError(NAME, `time: missing unit in duration ${quote(orig)}`);
  const unitText = s.slice(i, j);
  const unit = UNITS.get(unitText);
  if (unit === undefined) throw builtinError(NAME, `time: unknown unit ${quote(unitText)} in duration ${quote(orig)}`);
  if (whole > MAX / unit) throw invalid(orig);
  let value = whole * unit;
  if (fraction > 0) {
    value += BigInt(Math.trunc(Number(unit) * fraction));
    if (value > MAX) throw invalid(orig);
  }
  return { value, next: j };
}

function parseDurationNs([value]) {
  const s = operandOf(NAME, 1, value, 'string');
  if (s === '') throw invalid(s);
  let rest = s;
  let neg = false;
  if (rest[0] === '-' || rest[0] === '+') {
    neg = rest[0] === '-';
    rest = rest.slice(1);
  }
  if (rest === '0') return num(0n);
  if (rest === '') throw invalid(s);
  let total = 0n;
  let at = 0;
  while (at < rest.length) {
    const { value: part, next } = piece(rest, at, s);
    total += part;
    if (total > MAX) throw invalid(s);
    at = next;
  }
  return num(neg ? -total : total);
}

defineBuiltin(NAME, { fn: parseDurationNs });
