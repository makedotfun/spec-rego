# L081-semver

`semver.is_valid` and `semver.compare`, in `src/builtins/semver.js`.

Strict Semantic Versioning 2.0.0: three numeric components with no leading zeros, dot-separated pre-release
identifiers (numeric ones with no leading zeros), and build metadata (leading zeros allowed) that precedence
ignores. `is_valid` takes `any`, so a non-string is false. `compare` answers -1, 0 or 1 by core, then
pre-release precedence (no pre-release above one; numeric identifiers below alphanumeric, compared
numerically; a shorter list below a longer it prefixes), and refuses an invalid operand with
`semver.compare: operand <pos>: string "<text>" is not a valid SemVer`.
