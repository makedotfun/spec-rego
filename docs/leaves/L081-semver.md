# L081-semver: semver.is_valid, semver.compare

Both builtins read strict Semantic Versioning 2.0.0, as OPA v1.23.0 does. A version is exactly
`MAJOR.MINOR.PATCH`: each core number is a non-negative integer with no leading zero (a lone `0`
is fine) and no `v` prefix, and OPA holds each in an int64, so `9223372036854775808.0.0` is not
valid. An optional `-` pre-release is dot-separated identifiers over `[0-9A-Za-z-]`, none empty,
with no leading zero on a purely numeric identifier (`1.2.3-01` and `1.2.3-` are invalid,
`1.2.3-0`, `1.2.3-0a` and `1.2.3---` are valid). An optional `+` build is identifiers over the
same set, none empty, leading zeros allowed (`1.2.3+01` is valid, `1.2.3+` is not).

`semver.is_valid(x)` takes any value and never errors: `true` for a string that parses, `false`
for everything else, a non-string included, so `semver.is_valid(1)` is `false`.

`semver.compare(a, b)` answers `-1`, `0` or `1` by SemVer precedence: core numbers compared
numerically, a pre-release below its release, pre-release identifiers left to right with numeric
identifiers compared numerically and ordered below alphanumeric ones (compared in ASCII order),
and a shorter identifier list below a longer one it prefixes — so `1.0.0-alpha < 1.0.0-alpha.1 <
1.0.0-alpha.beta < 1.0.0-beta < 1.0.0-beta.2 < 1.0.0-beta.11 < 1.0.0-rc.1 < 1.0.0`. Build
metadata is validated and then ignored, so `semver.compare("1.2.3+01", "1.2.3+2")` is `0`.

Both operands are type-checked as strings first; a string that does not parse is an
`eval_builtin_error` naming the first bad operand, `semver.compare: operand 1: string "1" is not
a valid SemVer`, the string Go-quoted. Without `--strict-builtin-errors` the call is undefined.

Tests: `test/L081-semver.js` (expected outcomes are OPA v1.23.0's).
