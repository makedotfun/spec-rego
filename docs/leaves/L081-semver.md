# L081-semver: semver.is_valid, semver.compare

Strict SemVer as OPA checks it: an optional leading `v`, `MAJOR.MINOR.PATCH` with no leading zeros, an
optional pre-release of dot-separated `[0-9A-Za-z-]` identifiers (a numeric one has no leading zero), and
optional build metadata of dot-separated `[0-9A-Za-z-]` identifiers (leading zeros allowed); no section
may be empty. `semver.is_valid(x)` answers whether `x` is such a string — false for a non-string, never
an error. `semver.compare(a, b)` answers -1, 0 or 1 by SemVer precedence: core numbers numerically, a
pre-release below the same core without one, pre-release identifiers left to right (numeric below
alphanumeric, numeric numerically, alphanumeric in ASCII order, a shorter prefix list below the longer),
build metadata ignored. An invalid operand throws `eval_builtin_error`:
`semver.compare: operand 1: string "1" is not a valid SemVer`; strict mode raises it, non-strict mode
leaves the call undefined.
