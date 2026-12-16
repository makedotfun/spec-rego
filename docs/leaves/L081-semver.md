# L081-semver

`semver.is_valid` and `semver.compare`, as OPA v1.23.0 answers them
(`v1/topdown/semver.go` over `internal/semver`).

- One strict parser for both: an optional leading `v`, exactly
  `major.minor.patch` as non-negative int64 components with no sign and no
  leading zero, dot-separated `[0-9A-Za-z-]` pre-release and build-metadata
  identifiers (non-empty), and no leading zero on a numeric pre-release
  identifier.
- `semver.is_valid` accepts any value and answers `false` for a non-string
  or an unparsable string; it never errors.
- `semver.compare` refuses a non-string with the usual operand type error
  and an invalid string with
  `semver.compare: operand <pos>: string "<text>" is not a valid SemVer`
  (operand 1 checked first), as an `eval_builtin_error`.
- Precedence is SemVer 2.0.0 item 11; build metadata is ignored. Numeric
  pre-release identifiers compare through Go's `strconv.Atoi` with its error
  ignored, so a value past int64 clamps to the int64 maximum, as in OPA.
