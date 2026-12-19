# L091-time-layout

`time.parse_ns(layout, value)` and `time.format(x)` with Go's reference layouts, in UTC.

## Behaviour

- A layout that is exactly one of OPA's ten accepted constant names — `ANSIC`, `UnixDate`, `RubyDate`,
  `RFC822`, `RFC822Z`, `RFC850`, `RFC1123`, `RFC1123Z`, `RFC3339`, `RFC3339Nano` — stands for that Go layout
  in both builtins. Every other string is a reference layout as it stands, so `Kitchen` is literal text, not
  a constant, while `3:04PM` is the Kitchen layout written out.
- `time.parse_ns` is Go's `time.Parse`: all reference elements (`2006`, `06`, `Jan`, `January`, `01`, `1`,
  `02`, `2`, `_2`, `__2`, `002`, `Mon`, `Monday`, `15`, `03`, `3`, `04`, `4`, `05`, `5`, `PM`, `pm`,
  fractional `.000`/`.999` with either separator, `MST`, and the numeric/ISO offsets `-0700`, `-07:00`,
  `-07`, `-070000`, `-07:00:00`, `Z0700`, `Z07:00`, `Z07`, `Z070000`, `Z07:00:00`). Omitted fields default to
  year 0, January 1, midnight; a two-digit year pivots at 69; the weekday is checked for syntax and otherwise
  ignored; a fractional second may follow the seconds field even when the layout has none (a fixed-width
  `.000` fraction rejects other widths); literal space runs match space runs. A zone name other than
  `UTC`/`GMT±h` records a zero offset, as Go does for an unknown abbreviation. The result must fit an int64
  of nanoseconds — the extremes `1677-09-21T00:12:43.145224192Z` and `2262-04-11T23:47:16.854775807Z` are
  exact — else the error is `time outside of valid range`. Parse failures are Go's `*time.ParseError`
  messages, including the range errors (`month out of range`, `day out of range`, `extra text: ...`).
- `time.format` takes `ns`, `[ns, tz]`, or `[ns, tz, layout]`. The layout defaults to `RFC3339Nano`, and an
  empty layout string defaults too. `ns` must be an exact integer in int64 range; a fraction or a magnitude
  past int64 is `timestamp too big`. Extra array elements are ignored, as OPA ignores them.
- Time zones other than UTC are out of scope: `""` and `"UTC"` (and `"Local"`, which the oracle runs as UTC)
  are UTC; any other name is `unknown time zone <name>`.

## Implementation

One file, `src/builtins/time-layout.js`, registering both builtins with `defineBuiltin`. The layout scanner
follows Go's `nextStdChunk` recognition rules (including `Jan`/`Mon` not matching before a lowercase letter,
`_2006` as a literal underscore plus the long year, and a fractional second only when the digit run is not
followed by another digit). The calendar is the proleptic Gregorian calendar computed from first principles
(days-from-civil and its inverse), and nanoseconds are `BigInt` throughout, so the leaf is exact at the int64
extremes and does not depend on the parent leaf's `civilOf` being landed first.

## Tests

`test/L091-time-layout.js` calls both builtins through the registry: the example instants, the int64
extremes, fractional-second widths, every reference element, zone offsets and names, the ten constant names,
Go's error messages, format defaults, and parse/format round trips.
