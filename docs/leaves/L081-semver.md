# L081-semver

`semver.is_valid` and `semver.compare` over strict Semantic Versioning 2.0.0: full
MAJOR.MINOR.PATCH, no leading zeros and no leading `v`, prerelease identifiers alphanumeric/hyphen
with no leading zero on a purely numeric one, build metadata identifiers alphanumeric/hyphen with
leading zeros allowed and ignored in precedence. `is_valid` takes any value and answers false for a
non-string; `compare` answers -1, 0 or 1 and refuses an invalid version with
`semver.compare: operand <n>: string "<s>" is not a valid SemVer` (eval_builtin_error).

Judgement calls, where the examples do not reach:

- The core numbers must fit a uint64, as the Go parser OPA uses reads them, so
  `18446744073709551616.0.0` is not valid.
- A purely numeric prerelease identifier too large for a uint64 is valid but compares as an
  alphanumeric identifier (above numeric ones, lexically among alphanumeric ones), as that parser's
  comparison does.
