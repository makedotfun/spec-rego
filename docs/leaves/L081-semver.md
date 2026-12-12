# L081-semver — semver.is_valid, semver.compare

`src/builtins/semver.js` registers both builtins as `{fn}` entries; no wiring file changes. `semver.is_valid`
takes any value, `semver.compare` takes two strings and returns a `RegoNumber` of -1, 0 or 1.

## Which semver OPA means

OPA v1.23.0's builtins (`v1/topdown/semver.go`) sit on OPA's own `internal/semver` package (a fork of
coreos/go-semver), not on Masterminds/semver and not on a plain reading of semver 2.0.0. Its `Parse` is what
`is_valid` answers, and its `Version.Compare` is what `compare` returns. Both were read from OPA's source at tag
`v1.23.0` and probed against the OPA binary; the OPA conformance cases in
`v1/test/cases/testdata/v1/semver{compare,isvalid}*` are covered by `test/L081-semver.js`.

Parsing, in order: strip one leading lowercase `v` (`V` is not stripped, `vv1.2.3` is invalid); split the build
metadata on the first `+`, which must be dot-separated identifiers of `[0-9A-Za-z-]`, each non-empty, leading
zeros allowed; split the prerelease on the first `-`, which must match the same character rule and whose purely
numeric identifiers must not have a leading zero (`01` and `00` are invalid, `0a` and `00a` are valid, `-` alone
is a valid identifier); the core must be exactly three dot-separated numbers, each with no leading zero unless it
is `0`, each fitting in an int64 (at most 9223372036854775807). Anything else — a partial version (`1`, `1.2`),
a fourth component, whitespace, non-ASCII, an empty section after `-` or `+` — is not a version.

Comparing: core numbers numerically, then a version without a prerelease is greater than one with it, then the
prerelease identifiers one by one — a numeric identifier is smaller than an alphanumeric one, numerics compare
by value, alphanumerics by ASCII order (`Z` < `a`, `alpha` > `ALPHA`), and fewer identifiers (a shared prefix)
is smaller. Build metadata never takes part.

## Two quirks that are load-bearing

**A numeric prerelease identifier is compared through Go's `strconv.Atoi`, which clamps an overflowing value to
the largest int64.** So `9999999999999999999999` (above the ceiling) ties with `9223372036854775807` and beats
`9223372036854775806`; the later identifiers then decide (`…9999.1` < `…5807.2`). This code clamps the same way
(`clampedDigits`). When the clamped tie is the last word on both sides, OPA's comparison loop never ends — it
spins at full CPU forever, as verified against the binary — so no oracle exists for that input and this code
returns 0 there instead of hanging. The same clamping is why the core numbers, which `Parse` reads with
`ParseInt`, reject anything above the ceiling instead of clamping it.

**An invalid version in `compare` is an `eval_builtin_error`, not undefined.** In non-strict mode the call is
undefined (the error is set aside, as with any builtin error); in strict mode the query's answer is the error:
`semver.compare: operand 1: string "1" is not a valid SemVer` — the bad string Go-`%q`-quoted (`goQuote`). A
non-string operand of `compare` is instead the runtime type error
`semver.compare: operand 1 must be string but got number` (OPA's `builtins.StringOperand`, via `operandOf`),
and a non-string operand of `is_valid` is simply false, never an error.

## Tests

- `test/L081-semver.js` (11 tests): the valid/invalid boundary table, non-string operands, the semver.org
  precedence chain, build metadata and the `v` prefix, the int64 clamping cases, invalid versions undefined
  non-strict and builtin errors strict, and a rule using both builtins.
- `/tmp/l081-compare.mjs` (not committed): 112 value cases and 6 strict-error cases run against the OPA v1.23.0
  binary and compared letter for letter — all 118 pass. The two both-overflow tie pairs are excluded from it:
  OPA never returns for them (see above) and the unit tests pin 0 instead.

## Known limits (outside this leaf)

- A call with a statically known wrong-type literal, e.g. `semver.compare(1, "1.0.0")`, is refused at compile
  time by the shared checker in `src/compiler/modules/calls.js` with the truncated
  `rego_type_error: semver.compare: invalid argument(s)`; OPA's checker adds the `have:`/`want:` lines. That
  file is not this leaf's to change. The runtime path (a value from `input`) reports the full operand message.
- `goQuote` covers Go `%q` for the strings OPA's suite exercises; a lone surrogate or a non-printable astral
  character would not be quoted exactly as Go quotes it.
