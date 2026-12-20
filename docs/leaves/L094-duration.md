# L094-duration: time.parse_duration_ns

The duration in nanoseconds a string names, as OPA v1.23.0's `parseExtendedDuration` over Go's
`time.ParseDuration`. A string with none of "dwy" in it is Go's alone: an optional sign, "0" alone
is zero, then segments of an integer part and an optional fraction (either may be empty, not both)
with a unit of ns, us, µs, μs, ms, s, m or h; the total may not pass 2^63-1, so the least int64
duration does not parse, and a fraction contributes Go's float64 term truncated. A string with a
"d", "w" or "y" in it must first match OPA's grammar whole — an optional sign, then segments of
[0-9.]+ and a unit (ms, us, µs with U+00B5 only, ns, or one lowercase letter) — and each d/w/y
segment is rewritten to hours through a float64 (24, 168 or 8760 hours, written with
`strconv.FormatFloat(hours, 'f', -1, 64)`) before Go's parser sees the string; a failure then
keeps Go's words but names the original string, quoted with %q where Go's own errors quote a byte
outside printable ASCII as \xNN. A wrong operand type is the usual operand error; any other
failure is a builtin error, undefined unless strict.
