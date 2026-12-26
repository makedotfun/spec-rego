// L094-duration: time.parse_duration_ns (Go's time.ParseDuration). Its row is in DESIGN.md "Leaves".
//
// OPA v1.23.0 reads a text without d, w and y with Go's time.ParseDuration (duration/go-duration.js). One that holds
// such a letter it first cuts into segments: after an optional sign, each a run of digits and dots followed at once by
// a unit (ms, us, µs with the micro sign U+00B5, ns, or any single letter a-z); a text that is something else is `time:
// invalid duration %q`, and so is one where a number of days, weeks or years is none ("1.5.5d"). A segment in days,
// weeks or years becomes hours (24, 168, 8760 a unit), its number multiplied as a float64 and written as Go's
// strconv.FormatFloat(x, 'f', -1, 64) ("1.5d" is "36h", "15250.1w" is "2562016.8000000003h"); the others stay as they
// are; and Go reads the whole, a failure being Go's with the text as it was. The answer is the count of nanoseconds.

import { builtinError, operandOf } from '../core/operands.js';
import { num } from '../core/number.js';
import { defineBuiltin } from '../core/registry.js';
import { quote } from '../core/text.js';
import { DurationError, parseGoDuration } from './duration/go-duration.js';

const HOURS = new Map([
  ['d', 24],
  ['w', 168],
  ['y', 8760],
]);
const SEGMENT = /([0-9.]+)(ms|us|µs|ns|[a-z])/y;

/** Go's strconv.FormatFloat(x, 'f', -1, 64): the shortest digits that read back as x, never in exponent form. */
function fixedShortest(x) {
  const [mantissa, exponent] = x.toExponential().split('e');
  const digits = mantissa.replace('-', '').replace('.', '');
  const point = Number(exponent) + 1;
  if (point <= 0) return `0.${'0'.repeat(-point)}${digits}`;
  if (point >= digits.length) return `${digits}${'0'.repeat(point - digits.length)}`;
  return `${digits.slice(0, point)}.${digits.slice(point)}`;
}

const invalid = (text) => new DurationError(`time: invalid duration ${quote(text)}`);

/** The text with its day, week and year segments in hours; throws when segments do not make up the text. */
function inHours(text) {
  let at = /^[-+]?/.exec(text)[0].length;
  let out = text.slice(0, at);
  do {
    SEGMENT.lastIndex = at;
    const [segment, digits, unit] = SEGMENT.exec(text) ?? [];
    if (segment === undefined) throw invalid(text);
    const hours = HOURS.has(unit) ? Number(digits) * HOURS.get(unit) : 0;
    if (!Number.isFinite(hours)) throw invalid(text);
    out += HOURS.has(unit) ? `${fixedShortest(hours)}h` : segment;
    at += segment.length;
  } while (at < text.length);
  return out;
}

/** The duration of `text` in nanoseconds (a bigint), as OPA reads it; throws DurationError. */
export function parseDuration(text) {
  if (!/[dwy]/.test(text)) return parseGoDuration(text);
  const hours = inHours(text);
  try {
    return parseGoDuration(hours);
  } catch (err) {
    if (!(err instanceof DurationError)) throw err;
    // Go names the text it read at the message's end; the text asked about takes its place.
    throw new DurationError(`${err.message.slice(0, err.message.lastIndexOf(' '))} ${quote(text)}`);
  }
}

defineBuiltin('time.parse_duration_ns', {
  fn: ([s], { name }) => {
    const text = operandOf(name, 1, s, 'string');
    try {
      return num(parseDuration(text));
    } catch (err) {
      if (err instanceof DurationError) throw builtinError(name, err.message);
      throw err;
    }
  },
});
