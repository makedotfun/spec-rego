# L081-semver

`semver.is_valid` and `semver.compare`, strict Semantic Versioning 2.0.0 as
OPA v1.23.0 checks it.

- A version is `MAJOR.MINOR.PATCH`, no leading zero in any number, then an
  optional pre-release of dot-separated `[0-9A-Za-z-]` identifiers (none
  empty, a numeric one with no leading zero), then optional build metadata
  of dot-separated identifiers (none empty, leading zeros allowed).
- `semver.is_valid` takes any value: a non-string or a malformed string is
  `false`, never an error.
- `semver.compare` takes two strings. A malformed one is
  `eval_builtin_error`: `semver.compare: operand <pos>: string "<text>" is
  not a valid SemVer`, the text Go-quoted.
- Precedence: the three numbers, a pre-release before the plain release,
  identifiers left to right (numeric numerically and below alphanumeric,
  alphanumeric in ASCII order, a shorter prefix list below the longer),
  build metadata ignored. Numbers of any size compare exactly, by digit
  count then digits, never through a double.
