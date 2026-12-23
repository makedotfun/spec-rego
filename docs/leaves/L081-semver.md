# L081-semver: semver.is_valid, semver.compare

OPA's internal/semver, as v1.23.0 gives it. A single leading `v` is stripped; build metadata after the
first `+` and the pre-release after the first `-` are dot-separated `[0-9A-Za-z-]` identifiers, none
empty, numeric pre-release identifiers without leading zeroes (metadata may have them). The core is
exactly `major.minor.patch`, each a signless decimal int64 without a leading zero. Comparison is SemVer
precedence with metadata ignored; a numeric pre-release identifier past int64 clamps at the ceiling,
as Go's `Atoi` leaves it. `semver.is_valid` answers `false` for a non-string too; `semver.compare`
refuses an invalid version as `semver.compare: operand 1: string "1" is not a valid SemVer`.

Tests: `test/L081-semver.js` (expected outcomes are OPA v1.23.0's).
