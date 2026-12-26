# L091-time-layout: time.parse_ns and time.format with Go's reference layouts, in UTC

`time.parse_ns(layout, value)` gives the nanoseconds since the Unix epoch of `value`, read with a Go layout.
`time.format(x)` gives the text of a time. Both follow OPA v1.23.0's `topdown/time.go`, which hands the work to
Go's `time.Parse` and `Time.Format`. This leaf ports those from Go's `src/time/format.go`.

## Files

- `src/builtins/time-layout.js`: the two builtins and OPA's handling of their operands.
- `src/builtins/time-layout/layout.js`: Go's layout elements: the `std` constants, `nextStdChunk`, and the named
  layouts OPA accepts (`acceptedTimeFormats`).
- `src/builtins/time-layout/scan.js`: the helpers of Go's parse: `getnum`, `getnum3`, `skip`, `lookup` and
  `match`, `atoi` and `leadingInt`, `parseNanoseconds`, the zone-name readers, `quote`, `daysBefore` and `daysIn`.
- `src/builtins/time-layout/parse.js`: Go's `parse`, one reader per element, and `ParseError.Error`.
- `src/builtins/time-layout/format.js`: Go's `appendFormat`, `appendInt` and `appendNano` for a time in UTC. It
  takes the calendar from L090's `civilOf`.
- `src/builtins/time-layout/timestamp.js`: how OPA reads time.format's nanoseconds (below). This is my own code,
  not a port.
- `src/builtins/time-layout/license.js`: Go's BSD licence, imported by the ported files.

## Layouts

A layout operand that names one of Go's constants stands for that constant's layout: `ANSIC`, `UnixDate`,
`RubyDate`, `RFC822`, `RFC822Z`, `RFC850`, `RFC1123`, `RFC1123Z`, `RFC3339` and `RFC3339Nano`. Any other text is
a layout itself, so `Kitchen` and `DateTime` are plain text.

## time.parse_ns

This is Go's `time.Parse(layout, value)`, then OPA's int64 check (`time outside of valid range`). Go reads the
layout and the value as bytes, so the port works on UTF-8 byte strings. Error messages quote values the way Go
does: `\xNN` for every byte under 0x20 or from 0x80 up. A mismatch can stop part-way through a character, as Go's
does.

Go's own behaviour carries over:

- elements missing from the layout default to year 0 and January 1, so a layout with no date is out of range;
- seconds may carry a fraction even when the layout has none;
- the weekday is checked for syntax only;
- day-of-year (`002`, `__2`) must agree with any month and day given;
- an offset of exactly -1 second is Go's "no offset" sentinel, so it counts as no offset at all.

**Local time is UTC**, as for OPA in the cases (DESIGN.md: time zones only `"UTC"` or `""`). A zone name read by
`MST`, other than `UTC`, is then unknown to the local zone, and Go gives the clock time as if it were UTC. That holds
for `PST` and for `GMT+3` alike.

## time.format

The operand is nanoseconds, `[ns]`, `[ns, zone]` or `[ns, zone, layout]`. Elements past the third are ignored.

- The default layout is `RFC3339Nano`, also when the layout operand is `""`.
- Wrong types give OPA's eval_type_error messages:
  - for a non-array that is not a number, or an empty array: `operand 1 must be either number (ns) or [number
    (ns), string (tz)]`;
  - for a wrong element: `operand 1 must be number` or `must be string`.
- The zone `""` or `UTC` is UTC. So is `Local`, local time being UTC.
- A name containing `..`, or starting with `/` or `\`, is Go's `time: invalid location name`. Any other name is
  `unknown time zone <name>`.

**The nanoseconds.** OPA reads the number's text into a Go `big.Float`, which rounds it to a 64-bit mantissa (to
nearest, ties to even), then takes `Int64`, which must be exact. So `1e18` is fine and `1.5` is `timestamp too big`,
like anything beyond an int64. A decimal that rounds to an integer at 64 bits is also fine, such as
`0.99999999999999999999999`. `timestamp.js` does this rounding exactly, with bigints.

## Limits

- **Time zones other than UTC.** OPA loads them from its zone database (`America/New_York` gives
  `1969-12-31T19:00:00-05:00` for 0). This leaf has no database and calls every such name unknown. DESIGN.md keeps
  them out of every wave's cases.

## Checked against

- Go itself, through harnesses run with `TZ=UTC`:
  - **Random layouts:** 580,000 layouts (240,000 of them on the final code), drawn from every element, the named and common layouts, and literal text
    with non-ASCII characters.
    - `Format` of a random int64 time agrees on every output.
    - `Parse` of Go's own output, as is or mutated with junk, cuts and zone names, agrees on every result and every
      error text.
  - **Nanosecond operands:** `big.Float.Int64` of 200,030 number texts (integers near both int64 ends, long
    decimals, exponents) agrees on every one.
- OPA itself, run with `TZ=UTC`: the leaf's 6 examples and 118 more probes, strict and non-strict. They cover:
  - every named layout;
  - every operand shape and type error;
  - zone names, invalid locations and the -1-second offset;
  - day-of-year, byte-level quoting, and fractions.
