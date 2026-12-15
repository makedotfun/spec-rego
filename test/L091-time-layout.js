// L091-time-layout: time.parse_ns and time.format (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's:
// Go's time.Parse and Time.Format in UTC, with OPA's named layouts resolved first.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings?.x);
const parse = (layout, value) => bound(`x := time.parse_ns(${JSON.stringify(layout)}, ${JSON.stringify(value)})`)[0];
const format = (arg) => bound(`x := time.format(${JSON.stringify(arg)})`)[0];
const formatNs = (ns, layout) => bound(`x := time.format([${ns}, ${JSON.stringify(layout)}])`)[0];
const strictError = (query) => {
  try {
    rego({ query, strict: true });
  } catch (e) {
    return e;
  }
  throw new Error(`no error for ${query}`);
};
const parseError = (layout, value) =>
  strictError(`x := time.parse_ns(${JSON.stringify(layout)}, ${JSON.stringify(value)})`);

test('named layouts parse', () => {
  assert.equal(parse('ANSIC', 'Mon Jan  2 15:04:05 2006'), 1136214245000000000);
  assert.equal(parse('UnixDate', 'Mon Jan  2 15:04:05 UTC 2006'), 1136214245000000000);
  assert.equal(parse('RubyDate', 'Mon Jan 02 15:04:05 -0700 2006'), 1136214245000000000 + 7 * 3600e9);
  assert.equal(parse('RFC822', '02 Jan 06 15:04 UTC'), 1136214245000000000 - 5e9);
  assert.equal(parse('RFC822Z', '02 Jun 17 19:00 -0700'), 1496455200000000000);
  assert.equal(parse('RFC850', 'Monday, 02-Jan-06 15:04:05 UTC'), 1136214245000000000);
  assert.equal(parse('RFC1123', 'Mon, 02 Jan 2006 15:04:05 UTC'), 1136214245000000000);
  assert.equal(parse('RFC1123Z', 'Mon, 02 Jan 2006 15:04:05 -0700'), 1136214245000000000 + 7 * 3600e9);
  assert.equal(parse('RFC3339', '2017-06-02T19:00:00-07:00'), 1496455200000000000);
  assert.equal(parse('RFC3339Nano', '1970-01-01T00:00:00.000000001Z'), 1);
  assert.equal(parse('Kitchen', '3:04PM'), undefined); // year 0 is outside the int64 range
  assert.equal(parse('Stamp', 'Jan  2 15:04:05'), undefined);
});

test('custom layouts: every element', () => {
  assert.equal(parse('2006-01-02T15:04:05Z07:00', '2017-06-02T19:00:00-07:00'), 1496455200000000000);
  assert.equal(parse('01/02 03:04:05PM \'06 -0700', '06/02 07:00:00PM \'17 -0700'), 1496455200000000000);
  assert.equal(parse('2 January 2006', '29 February 2024'), 1709164800000000000);
  assert.equal(parse('Jan 2, 2006', 'dec 31, 2024'), 1735603200000000000); // names match case-insensitively
  assert.equal(parse('Mon 2006-01-02', 'Fri 2024-02-29'), 1709164800000000000); // weekday ignored
  assert.equal(parse('2006-1-2', '2024-2-9'), parse('2006-01-02', '2024-02-09'));
  assert.equal(parse('2006-01-_2', '2024-02- 9'), parse('2006-01-02', '2024-02-09'));
  assert.equal(parse('2006 002', '2024 060'), 1709164800000000000); // day of year, leap
  assert.equal(parse('2006 __2', '2024 366'), 1735603200000000000);
  assert.equal(parse('2006-01-02 3:4:5pm', '1970-01-01 12:0:0pm'), 43200000000000);
  assert.equal(parse('2006-01-02 03:04PM', '1970-01-01 12:00AM'), 0);
  assert.equal(parse('06-01-02', '69-01-01'), -31536000000000000); // two-digit year pivot
  assert.equal(parse('06-01-02', '68-01-01'), 3092601600000000000);
  assert.equal(parse('2006-01-02 15:04:05 -07', '1970-01-01 01:00:00 +01'), 0);
  assert.equal(parse('2006-01-02 15:04:05 -070000', '1970-01-01 00:00:01 +000001'), 0);
  assert.equal(parse('2006-01-02 15:04:05 Z07', '1970-01-01 00:00:00 Z'), 0);
  assert.equal(parse('2006-01-02 15:04:05 Z0700', '1970-01-01 01:00:00 +0100'), 0);
  assert.equal(parse('2006-01-02 15:04:05 MST', '1970-01-01 03:00:00 GMT+3'), 0);
  assert.equal(parse('2006-01-02 15:04:05 MST', '1970-01-01 00:00:00 PST'), 0); // unknown zone: zero offset
  assert.equal(parse('2006-01-02 15:04:05 MST', '1970-01-01 00:00:00 +03'), 0); // signed zone name: zero too
});

test('fractions: implicit, fixed width, any width, comma', () => {
  assert.equal(parse('2006-01-02T15:04:05Z07:00', '2024-01-01T00:00:00.123456789Z'), 1704067200123456789);
  assert.equal(parse('2006-01-02T15:04:05.000Z07:00', '2024-01-01T00:00:00.123Z'), 1704067200123000000);
  assert.equal(parse('2006-01-02T15:04:05.000Z07:00', '2024-01-01T00:00:00.1Z'), undefined);
  assert.equal(parse('15:04:05.999', '00:00:00'), undefined); // absent fraction stands; year 0 out of range
  assert.equal(parse('2006-01-02 15:04:05,999', '1970-01-01 00:00:00,5'), 500000000);
  assert.equal(parse('2006-01-02 15:04:05', '1970-01-01 00:00:00,25'), 250000000);
  assert.equal(parse('2006-01-02 15:04:05.999999999', '1970-01-01 00:00:00.1234567899'), 123456789);
});

test('the int64 nanosecond bounds are exact', () => {
  const text = (v) => rego({ query: `x := time.parse_ns("2006-01-02T15:04:05Z07:00", ${JSON.stringify(v)})` });
  assert.ok(text('1677-09-21T00:12:43.145224192-00:00').includes('-9223372036854775808'));
  assert.ok(text('2262-04-11T23:47:16.854775807-00:00').includes('9223372036854775807'));
  for (const v of ['1677-09-21T00:12:43.145224191Z', '2262-04-11T23:47:16.854775808Z', '0001-01-01T00:00:00Z']) {
    const e = parseError('2006-01-02T15:04:05Z07:00', v);
    assert.equal(e.code, 'eval_builtin_error', v);
    assert.equal(e.message, 'time.parse_ns: time outside of valid range', v);
  }
});

test("Go's ParseError text, letter for letter", () => {
  const cases = [
    ['2006-01-02', '2024/02/03', 'parsing time "2024/02/03" as "2006-01-02": cannot parse "/02/03" as "-"'],
    ['2006-01-02', '2024-02', 'parsing time "2024-02" as "2006-01-02": cannot parse "" as "-"'],
    ['2006-01-02', '2024-02-03x', 'parsing time "2024-02-03x": extra text: "x"'],
    ['2006-01-02', '2024-13-01', 'parsing time "2024-13-01": month out of range'],
    ['2006-01-02', '2024-00-01', 'parsing time "2024-00-01": month out of range'],
    ['15:04:05', '24:00:00', 'parsing time "24:00:00": hour out of range'],
    ['03:04PM', '13:04PM', 'parsing time "13:04PM": hour out of range'],
    ['15:04', '12:60', 'parsing time "12:60": minute out of range'],
    ['15:04:05', '12:00:60', 'parsing time "12:00:60": second out of range'],
    ['2006-01-02', '2023-02-29', 'parsing time "2023-02-29": day out of range'],
    ['2006-01-02', '2024-02-00', 'parsing time "2024-02-00": day out of range'],
    ['2006 002', '2023 366', 'parsing time "2023 366": day-of-year out of range'],
    ['2006-01 002', '2024-03 060', 'parsing time "2024-03 060": day-of-year does not match month'],
    ['2006-01-02 002', '2024-02-28 060', 'parsing time "2024-02-28 060": day-of-year does not match day'],
    ['-0700', '+2500', 'parsing time "+2500": time zone offset hour out of range'],
    ['-0700', '+0061', 'parsing time "+0061": time zone offset minute out of range'],
    ['-070000', '+000061', 'parsing time "+000061": time zone offset second out of range'],
    ['15:04:05.000', '00:00:00.-12', 'parsing time "00:00:00.-12": fractional second out of range'],
    ['Jan 2006', 'Foo 2024', 'parsing time "Foo 2024" as "Jan 2006": cannot parse "Foo 2024" as "Jan"'],
    ['MST', 'UT', 'parsing time "UT" as "MST": cannot parse "UT" as "MST"'],
    ['2006', '24', 'parsing time "24" as "2006": cannot parse "24" as "2006"'],
  ];
  for (const [layout, value, message] of cases) {
    const e = parseError(layout, value);
    assert.equal(e.code, 'eval_builtin_error', value);
    assert.equal(e.message, `time.parse_ns: ${message}`, value);
  }
  // Non-strict: undefined, not an error.
  assert.deepEqual(bound('x := time.parse_ns("2006-01-02", "nope")'), []);
});

test('space runs in the layout match space runs in the value', () => {
  assert.equal(parse('2006 01 02', '2024  02   29'), 1709164800000000000);
  assert.equal(parse('ANSIC', 'Thu Feb 29 00:00:00 2024'), 1709164800000000000);
});

test('time.format: bare, layout, and timezone forms', () => {
  assert.equal(format(0), '1970-01-01T00:00:00Z');
  assert.equal(bound('x := time.format(1496455200000000000)')[0], '2017-06-03T02:00:00Z');
  assert.equal(format(123456789), '1970-01-01T00:00:00.123456789Z');
  assert.equal(format([0, 'Mon Jan _2 15:04:05 MST 2006']), 'Thu Jan  1 00:00:00 UTC 1970');
  assert.equal(format([0, 'RFC1123']), 'Thu, 01 Jan 1970 00:00:00 UTC');
  assert.equal(format([0, 'Kitchen']), '12:00AM');
  assert.equal(format([0, '2006-01-02', 'UTC']), '1970-01-01');
  assert.equal(format([0, '2006-01-02', '']), '1970-01-01');
  assert.equal(format([-1, '2006-01-02 15:04:05.999999999']), '1969-12-31 23:59:59.999999999');
});

test('time.format: every element', () => {
  const ns = '1709164800123456789'; // 2024-02-29T00:00:00.123456789Z, a Thursday
  assert.equal(
    formatNs(ns, 'Monday January 2 2006 15:04:05.000 -0700 MST'),
    'Thursday February 29 2024 00:00:00.123 +0000 UTC',
  );
  assert.equal(formatNs(ns, '06 1 01 Jan Mon 2 _2 02 002 __2'), '24 2 02 Feb Thu 29 29 29 060  60');
  assert.equal(formatNs(ns, '3 03 4 04 5 05 PM pm'), '12 12 0 00 0 00 AM am');
  assert.equal(formatNs(ns, 'Z07 Z0700 Z07:00 Z070000 Z07:00:00'), 'Z Z Z Z Z');
  assert.equal(formatNs(ns, '-07 -0700 -07:00 -070000 -07:00:00'), '+00 +0000 +00:00 +000000 +00:00:00');
  assert.equal(formatNs(ns, '05.999'), '00.123');
  assert.equal(format([100000000, '05.999']), '00.1');
  assert.equal(format([0, '05.999']), '00');
  assert.equal(format([0, '05,000']), '00,000');
  assert.equal(formatNs(ns, '05.0000000000'), '00.123456789'); // at most nine digits
  assert.equal(formatNs(ns, 'Janx _2006'), 'Janx _2024'); // literal text stands
});

test('time.format errors', () => {
  for (const arg of ['9223372036854775808', '-9223372036854775809', '1.5', '1582977600 * 10e12']) {
    const e = strictError(`x := time.format(${arg})`);
    assert.equal(e.code, 'eval_builtin_error', arg);
    assert.equal(e.message, 'time.format: timestamp too big', arg);
  }
  assert.equal(bound('x := time.format(1.0)')[0], '1970-01-01T00:00:00.000000001Z');
  const zone = strictError('x := time.format([0, "2006", "Nowhere/Special"])');
  assert.equal(zone.message, 'time.format: unknown time zone Nowhere/Special');
  for (const arg of ['"x"', 'true', '[]', '[0]', '[0, 1]', '["0", "2006"]', '[0, "2006", 1]', '[0, "2006", "UTC", 1]']) {
    let e;
    try {
      rego({ query: 'x := time.format(input)', input: arg, strict: true });
    } catch (err) {
      e = err;
    }
    assert.equal(e.code, 'eval_type_error', arg);
    assert.match(e.message, /^time\.format: operand 1 must be one of \{number, array\} but got /, arg);
  }
});

test('time.parse_ns operand types', () => {
  const viaInput = (input) => {
    try {
      rego({ query: 'x := time.parse_ns(input.a, input.b)', input, strict: true });
    } catch (e) {
      return e;
    }
    throw new Error(`no error for ${input}`);
  };
  const e1 = viaInput('{"a": 1, "b": "x"}');
  assert.equal(e1.code, 'eval_type_error');
  assert.equal(e1.message, 'time.parse_ns: operand 1 must be string but got number');
  const e2 = viaInput('{"a": "2006", "b": 1}');
  assert.equal(e2.message, 'time.parse_ns: operand 2 must be string but got number');
});

test('round trip through a layout', () => {
  const layout = 'Mon, 02 Jan 2006 15:04:05.999999999 -0700';
  assert.equal(parse(layout, formatNs('1496455200123456789', layout)), 1496455200123456789);
});
