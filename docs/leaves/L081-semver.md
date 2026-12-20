# L081-semver: semver.is_valid, semver.compare

`semver.is_valid(vsn)` answers whether `vsn` is a valid SemVer string, and `false` for
every non-string. `semver.compare(a, b)` answers -1, 0 or 1 as `a` precedes, equals or
follows `b` in SemVer precedence.

Validity is the strict SemVer 2.0.0 shape: `MAJOR.MINOR.PATCH` with an optional
hyphen-led pre-release and optional plus-led build metadata, each a dot-separated list of
non-empty identifiers over ASCII letters, digits and hyphens. Core numbers and all-digit
pre-release identifiers carry no leading zero; build identifiers may. A leading `v`, a
partial core, an empty section or identifier, and a core number past the Go int64 range
OPA holds it in are all invalid.

Precedence compares the core numbers numerically, ranks a pre-release below the release
it leads to, then compares pre-release identifiers left to right: numeric identifiers
numerically and below alphanumeric ones, alphanumeric identifiers in ASCII order, and a
longer list above a shorter one it extends. Build metadata is ignored. An all-digit
pre-release identifier too large for a Go int64 is compared as an alphanumeric identifier,
as OPA's numeric parse of it fails.

A non-string operand of `semver.compare` is an `eval_type_error`; an invalid string is an
`eval_builtin_error` of the form `semver.compare: operand 1: string "1" is not a valid
SemVer`, with the string quoted as Go quotes it. As with every builtin, either error
leaves the call undefined unless strict builtin errors are on.

Implemented in `src/builtins/semver.js`.
