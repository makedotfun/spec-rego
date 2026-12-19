// L091-time-layout: time.parse_ns and time.format with Go's reference layouts, in UTC. Expected outcomes are
// OPA v1.23.0's (Go's time.Parse / Time.Format with OPA's constant names and range checks). The builtins are
// called through the registry, so the leaf is tested without the rest of the pipeline.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { num } from '../src/core/number.js';
import { builtinOf } from '../src/core/registry.js';
import '../src/builtins/time-layout.js';

const parseFn = builtinOf('time.parse_ns').fn;
const formatFn = builtinOf('time.format').fn;
const parse = (layout, value) => parseFn([layout, value]).text;
const format = (x) => formatFn([Array.isArray(x)
  ? x.map((e, i) => (i === 0 ? num(e) : e))
  : num(x)]);

function fails(fn, code, message) {
  assert.throws(fn, (err) => {
    assert.deepEqual([err.name, err.code, err.message], ['RegoError', code, message]);
    return true;
  });
}
const parseFails = (layout, value, message) => fails(() => parse(layout, value), 'eval_builtin_error', message);

// 2017-06-02T19:00:00-07:00, the instant the examples use.
const T = '1496455200000000000';

test('parse_ns: the example layouts and instants', () => {
  assert.equal(parse('2006-01-02T15:04:05Z07:00', '2017-06-02T19:00:00-07:00'), T);
  assert.equal(parse('01/02 03:04:05PM \'06 -0700', '06/02 07:00:00PM \'17 -0700'), T);
  assert.equal(parse('02 Jan 06 15:04 -0700', '02 Jun 17 19:00 -0700'), T);
  assert.equal(parse('RFC822Z', '02 Jun 17 19:00 -0700'), T);
  assert.equal(parse('RFC3339', '2017-06-03T02:00:00Z'), T);
  assert.equal(parse('2006-01-02', '1970-01-01'), '0');
  assert.equal(parse('2006-01-02', '1969-12-31'), '-86400000000000');
});

test('parse_ns: int64 extremes are exact, one nanosecond past them is out of range', () => {
  assert.equal(parse('2006-01-02T15:04:05Z07:00', '1677-09-21T00:12:43.145224192-00:00'), '-9223372036854775808');
  assert.equal(parse('2006-01-02T15:04:05Z07:00', '2262-04-11T23:47:16.854775807-00:00'), '9223372036854775807');
  parseFails('2006-01-02T15:04:05Z07:00', '1677-09-21T00:12:43.145224191-00:00',
    'time.parse_ns: time outside of valid range');
  parseFails('2006-01-02T15:04:05Z07:00', '2262-04-11T23:47:16.854775808-00:00',
    'time.parse_ns: time outside of valid range');
  parseFails('2006-01-02', '0001-01-01', 'time.parse_ns: time outside of valid range');
  parseFails('2006-01-02', '9999-12-31', 'time.parse_ns: time outside of valid range');
});

test('parse_ns: fractional seconds, implicit and by layout', () => {
  const base = '1704067200'; // 2024-01-01T00:00:00Z in seconds
  assert.equal(parse('2006-01-02T15:04:05Z07:00', '2024-01-01T00:00:00.123456789Z'), `${base}123456789`);
  assert.equal(parse('2006-01-02T15:04:05Z07:00', '2024-01-01T00:00:00,1Z'), `${base}100000000`);
  assert.equal(parse('2006-01-02T15:04:05Z07:00', '2024-01-01T00:00:00.1234567890123Z'), `${base}123456789`);
  assert.equal(parse('2006-01-02T15:04:05.000Z07:00', '2024-01-01T00:00:00.123Z'), `${base}123000000`);
  assert.equal(parse('2006-01-02T15:04:05,000Z07:00', '2024-01-01T00:00:00.123Z'), `${base}123000000`);
  assert.equal(parse('2006-01-02T15:04:05.999999999Z07:00', '2024-01-01T00:00:00Z'), `${base}000000000`);
  assert.equal(parse('2006-01-02T15:04:05.999Z07:00', '2024-01-01T00:00:00.123456789Z'), `${base}123456789`);
  // A fixed-width fraction rejects other widths.
  parseFails('2006-01-02T15:04:05.000Z07:00', '2024-01-01T00:00:00.1Z',
    'time.parse_ns: parsing time "2024-01-01T00:00:00.1Z" as "2006-01-02T15:04:05.000Z07:00": cannot parse ".1Z" as ".000"');
  parseFails('2006-01-02T15:04:05.000Z07:00', '2024-01-01T00:00:00Z',
    'time.parse_ns: parsing time "2024-01-01T00:00:00Z" as "2006-01-02T15:04:05.000Z07:00": cannot parse "Z" as ".000"');
});

test('parse_ns: every reference element', () => {
  // 2024-02-29 was a Thursday; 12:34:56 UTC.
  const leap = String(Date.UTC(2024, 1, 29, 12, 34, 56) * 1000000);
  assert.equal(parse('Mon Jan 2 15:04:05 2006', 'Thu Feb 29 12:34:56 2024'), leap);
  assert.equal(parse('Monday January _2 3:4:5pm 06', 'Thursday February 29 12:34:56pm 24'), leap);
  assert.equal(parse('1/2/06 03:04:05 PM', '2/29/24 12:34:56 PM'), leap);
  assert.equal(parse('2006-002 15:04:05', '2024-060 12:34:56'), leap);
  assert.equal(parse('2006-__2 15:04:05', '2024- 60 12:34:56'), leap);
  assert.equal(parse('Jan _2 15:04:05 2006', 'Feb  9 12:34:56 2024'),
    String(Date.UTC(2024, 1, 9, 12, 34, 56) * 1000000));
  // Weekday and month names are case-insensitive; the weekday need not agree with the date.
  assert.equal(parse('Mon Jan 2 2006', 'fri fEB 29 2024'), String(Date.UTC(2024, 1, 29) * 1000000));
  // AM/PM edges: 12AM is midnight, 12PM is noon, 0 with PM is noon.
  assert.equal(parse('2006-01-02 3:04PM', '2024-01-01 12:00AM'), '1704067200000000000');
  assert.equal(parse('2006-01-02 3:04PM', '2024-01-01 12:00PM'), '1704110400000000000');
  assert.equal(parse('2006-01-02 3:04pm', '2024-01-01 0:00pm'), '1704110400000000000');
  // A two-digit year pivots at 69.
  assert.equal(parse('02 Jan 06', '01 Jan 69'), '-31536000000000000');
  assert.equal(parse('02 Jan 06', '01 Jan 68'), '3092601600000000000');
  // Omitted fields default to January 1 of year 0 at midnight: out of int64 range, but a time-only layout
  // with an offset still lands there.
  parseFails('3:04pm', '3:04pm', 'time.parse_ns: time outside of valid range');
  // Literal runs of spaces match runs of spaces.
  assert.equal(parse('2006-01-02 15:04', '2024-01-01    00:00'), '1704067200000000000');
});

test('parse_ns: zone offsets and names', () => {
  const utc = '1704067200000000000'; // 2024-01-01T00:00:00Z
  assert.equal(parse('2006-01-02T15:04:05-0700', '2024-01-01T05:30:00+0530'), utc);
  assert.equal(parse('2006-01-02T15:04:05-07:00', '2023-12-31T19:00:00-05:00'), utc);
  assert.equal(parse('2006-01-02T15:04:05-07', '2024-01-01T05:00:00+05'), utc);
  assert.equal(parse('2006-01-02T15:04:05-070000', '2024-01-01T00:00:30+000030'), utc);
  assert.equal(parse('2006-01-02T15:04:05-07:00:00', '2024-01-01T00:00:30+00:00:30'), utc);
  assert.equal(parse('2006-01-02T15:04:05Z0700', '2024-01-01T00:00:00Z'), utc);
  assert.equal(parse('2006-01-02T15:04:05Z07', '2024-01-01T05:00:00+05'), utc);
  assert.equal(parse('2006-01-02T15:04:05Z070000', '2024-01-01T00:00:00Z'), utc);
  assert.equal(parse('2006-01-02T15:04:05Z07:00:00', '2023-12-31T19:00:00-05:00:00'), utc);
  // Offsets of 24 hours, 60 minutes and 60 seconds are read as written.
  assert.equal(parse('2006-01-02T15:04:05-0700', '2024-01-02T00:00:00+2400'), utc);
  assert.equal(parse('2006-01-02T15:04:05-0700', '2024-01-01T01:00:00+0060'), utc);
  // MST: UTC pins UTC, GMT±h shifts, an unknown abbreviation records a zero offset.
  assert.equal(parse('02 Jan 06 15:04 MST', '01 Jan 24 00:00 UTC'), utc);
  assert.equal(parse('02 Jan 06 15:04 MST', '01 Jan 24 00:00 GMT'), utc);
  assert.equal(parse('02 Jan 06 15:04 MST', '01 Jan 24 03:00 GMT+3'), utc);
  assert.equal(parse('02 Jan 06 15:04 MST', '31 Dec 23 19:00 GMT-5'), utc);
  assert.equal(parse('02 Jan 06 15:04 MST', '01 Jan 24 00:00 PST'), utc);
  assert.equal(parse('02 Jan 06 15:04 MST', '01 Jan 24 00:00 ChST'), utc);
  assert.equal(parse('02 Jan 06 15:04 MST', '01 Jan 24 00:00 WITA'), utc);
});

test('parse_ns: the ten constant names, and only those', () => {
  const utc = '1704067200000000000';
  assert.equal(parse('ANSIC', 'Mon Jan  1 00:00:00 2024'), utc);
  assert.equal(parse('UnixDate', 'Mon Jan  1 00:00:00 UTC 2024'), utc);
  assert.equal(parse('RubyDate', 'Mon Jan 01 00:00:00 +0000 2024'), utc);
  assert.equal(parse('RFC822', '01 Jan 24 00:00 UTC'), utc);
  assert.equal(parse('RFC850', 'Monday, 01-Jan-24 00:00:00 UTC'), utc);
  assert.equal(parse('RFC1123', 'Mon, 01 Jan 2024 00:00:00 UTC'), utc);
  assert.equal(parse('RFC1123Z', 'Mon, 01 Jan 2024 00:00:00 +0000'), utc);
  assert.equal(parse('RFC3339Nano', '2024-01-01T00:00:00.5Z'), '1704067200500000000');
  // "Kitchen" is not an OPA constant name: it is a layout of literal text (with no reference element in it).
  parseFails('Kitchen', '3:04PM',
    'time.parse_ns: parsing time "3:04PM" as "Kitchen": cannot parse "3:04PM" as "Kitchen"');
  assert.equal(parse('3:04PM 2006-01-02', '12:00AM 2024-01-01'), utc);
});

test('parse_ns: errors in Go\'s words', () => {
  parseFails('2006-01-02', '2024-13-01', 'time.parse_ns: parsing time "2024-13-01": month out of range');
  parseFails('2006-01-02', '2024-00-01', 'time.parse_ns: parsing time "2024-00-01": month out of range');
  parseFails('2006-01-02', '2024-02-30', 'time.parse_ns: parsing time "2024-02-30": day out of range');
  parseFails('2006-01-02', '2023-02-29', 'time.parse_ns: parsing time "2023-02-29": day out of range');
  parseFails('2006-01-02', '2024-01-00', 'time.parse_ns: parsing time "2024-01-00": day out of range');
  parseFails('15:04:05', '24:00:00', 'time.parse_ns: parsing time "24:00:00": hour out of range');
  parseFails('03:04PM', '13:04PM', 'time.parse_ns: parsing time "13:04PM": hour out of range');
  parseFails('15:04', '12:60', 'time.parse_ns: parsing time "12:60": minute out of range');
  parseFails('15:04:05', '12:00:60', 'time.parse_ns: parsing time "12:00:60": second out of range');
  parseFails('2006-002', '2023-366', 'time.parse_ns: parsing time "2023-366": day-of-year out of range');
  parseFails('2006-01-02', '2024/01/02',
    'time.parse_ns: parsing time "2024/01/02" as "2006-01-02": cannot parse "/01/02" as "-"');
  parseFails('2006-01-02', '2024-01-02x', 'time.parse_ns: parsing time "2024-01-02x": extra text: "x"');
  parseFails('2006-01-02', '24-01-02',
    'time.parse_ns: parsing time "24-01-02" as "2006-01-02": cannot parse "24-01-02" as "2006"');
  parseFails('Jan 2006', 'Foo 2024',
    'time.parse_ns: parsing time "Foo 2024" as "Jan 2006": cannot parse "Foo 2024" as "Jan"');
  parseFails('2006-01-02T15:04:05Z07:00', '2024-01-01T00:00:00+25:00',
    'time.parse_ns: parsing time "2024-01-01T00:00:00+25:00": time zone offset hour out of range');
  parseFails('2006-01-02T15:04:05Z07:00', '2024-01-01T00:00:00+00:61',
    'time.parse_ns: parsing time "2024-01-01T00:00:00+00:61": time zone offset minute out of range');
  fails(() => parseFn([num(1), 'x']), 'eval_type_error',
    'time.parse_ns: operand 1 must be string but got number');
  fails(() => parseFn(['2006', num(2)]), 'eval_type_error',
    'time.parse_ns: operand 2 must be string but got number');
});

test('format: defaults, zones and layouts', () => {
  assert.equal(format(T), '2017-06-03T02:00:00Z');
  assert.equal(format('1704067200123456789'), '2024-01-01T00:00:00.123456789Z');
  assert.equal(format(['1704067200123456789', 'UTC']), '2024-01-01T00:00:00.123456789Z');
  assert.equal(format(['1704067200123456789', '']), '2024-01-01T00:00:00.123456789Z');
  assert.equal(format(['1704067200123456789', 'UTC', '']), '2024-01-01T00:00:00.123456789Z');
  assert.equal(format([T, 'UTC', 'RFC822Z']), '03 Jun 17 02:00 +0000');
  assert.equal(format([T, 'UTC', 'Mon Jan _2 15:04:05 MST 2006']), 'Sat Jun  3 02:00:00 UTC 2017');
  assert.equal(format([T, 'UTC', 'Monday, January 2, 2006 3:04:05pm']), 'Saturday, June 3, 2017 2:00:00am');
  assert.equal(format([T, 'UTC', '01/02 03:04:05PM \'06 -0700']), '06/03 02:00:00AM \'17 +0000');
  assert.equal(format(['0', 'UTC', '2006-01-02 15:04:05 -07:00 MST']), '1970-01-01 00:00:00 +00:00 UTC');
  assert.equal(format(['0', 'UTC', 'Z07 Z0700 Z07:00 Z070000 Z07:00:00 -07 -0700']), 'Z Z Z Z Z +00 +0000');
  assert.equal(format(['-1', 'UTC', '2006-01-02T15:04:05.999999999Z07:00']), '1969-12-31T23:59:59.999999999Z');
  assert.equal(format(['-9223372036854775808', 'UTC', 'RFC3339Nano']), '1677-09-21T00:12:43.145224192Z');
  assert.equal(format(['9223372036854775807', 'UTC', 'RFC3339Nano']), '2262-04-11T23:47:16.854775807Z');
  // Extra array elements are ignored, as OPA ignores them.
  assert.equal(formatFn([[num(0), 'UTC', '2006', 'ignored']]), '1970');
});

test('format: fractional seconds and day-of-year', () => {
  const ns = '1704067200123000000'; // .123 exactly
  assert.equal(format([ns, 'UTC', '05.000']), '00.123');
  assert.equal(format([ns, 'UTC', '05.999']), '00.123');
  assert.equal(format([ns, 'UTC', '05.999999999']), '00.123');
  assert.equal(format([ns, 'UTC', '05,000000']), '00,123000');
  assert.equal(format(['1704067200000000000', 'UTC', '05.999']), '00');
  assert.equal(format(['1704067200000000000', 'UTC', '05.000']), '00.000');
  assert.equal(format(['1704067200000001000', 'UTC', '05.99']), '00');
  // 2024-02-29 is day 60 of a leap year.
  const leap = String(Date.UTC(2024, 1, 29) * 1000000);
  assert.equal(format([leap, 'UTC', '2006-002 __2']), '2024-060  60');
  assert.equal(format(['0', 'UTC', '__2 002']), '  1 001');
});

test('format: round trips through parse_ns', () => {
  for (const layout of ['RFC3339Nano', '2006-01-02T15:04:05.000000000Z07:00', 'Mon Jan _2 15:04:05 2006']) {
    const cases = layout.includes('Mon')
      ? ['0', T, '9223372036854775807', '1704067200123456789']
      : ['0', T, '-9223372036854775808', '9223372036854775807', '1704067200123456789'];
    for (const ns of cases) {
      const text = format([ns, 'UTC', layout]);
      const back = parse(layout, text);
      if (layout.includes('Mon')) assert.equal(back, String(BigInt(ns) / 1000000000n * 1000000000n));
      else assert.equal(back, ns);
    }
  }
});

test('format: errors in OPA\'s words', () => {
  fails(() => format('15829776000000000000000000'), 'eval_builtin_error', 'time.format: timestamp too big');
  fails(() => format('9223372036854775808'), 'eval_builtin_error', 'time.format: timestamp too big');
  fails(() => format('-9223372036854775809'), 'eval_builtin_error', 'time.format: timestamp too big');
  fails(() => format('1.5'), 'eval_builtin_error', 'time.format: timestamp too big');
  fails(() => formatFn(['x']), 'eval_type_error',
    'time.format: operand 1 must be either number (ns) or [number (ns), string (tz)] but got string');
  fails(() => formatFn([[]]), 'eval_type_error',
    'time.format: operand 1 must be either number (ns) or [number (ns), string (tz)] but got array');
  fails(() => formatFn([['0', 'UTC']]), 'eval_type_error',
    'time.format: operand 1 must be number but got string');
  fails(() => formatFn([[num(0), num(1)]]), 'eval_type_error',
    'time.format: operand 1 must be string but got number');
  fails(() => formatFn([[num(0), 'UTC', num(1)]]), 'eval_type_error',
    'time.format: operand 1 must be string but got number');
  fails(() => format([0, 'Europe/Paris']), 'eval_builtin_error',
    'time.format: unknown time zone Europe/Paris');
});
