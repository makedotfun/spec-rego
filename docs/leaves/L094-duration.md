# L094-duration

Implemented `time.parse_duration_ns` in `src/builtins/duration.js`: Go's
`time.ParseDuration` grammar with OPA's extra `d` (24h), `w` (7d) and `y` (365d) units,
alongside `ns`, `us`, both micro-sign spellings of `µs`, `ms`, `s`, `m` and `h`.
Components may repeat and come in any order; a bare signed or unsigned `0` is the only
unitless form, and numbers may be `.5` or `1.`.

The magnitude is accumulated up to 2^63, so `-9223372036854775808ns` parses to the int64
minimum while its positive twin overflows. Fractions stop accumulating once the numerator
would pass 2^63 (later digits are dropped) and contribute through Go's float64
computation, truncated. Errors keep Go's wording under the builtin's name:
`time: invalid duration "<s>"`, `time: missing unit in duration "<s>"` and
`time: unknown unit "<u>" in duration "<s>"`, with Go-quoted texts; a non-string operand
is the usual operand type error.

- Public examples: L094-duration went from 0/4 to **4/4**. Over all public examples the
  only change was this leaf: 1608 passed before, 1612 after, no leaf regressed.
- New tests in `test/L094-duration.js` (7 tests) cover every unit, compounds, signs,
  fractions, zero forms, both int64 ends, and the missing/unknown-unit and malformed
  errors with their whole messages. Repository tests: 305 passed, 9 failed, the same
  9 failures as before this change (298 passed of 307 then; the 7 new tests all pass).
- No OPA binary was available in this environment, so there was no direct cross-check
  against `opa eval`; the expected values are from the public examples and Go's documented
  duration grammar. The main remaining risk is an OPA-specific deviation in the exact
  error-message prefix or in the Greek-mu (`μs`) spelling, which Go accepts and OPA's
  documentation does not list.
