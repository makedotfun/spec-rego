# L081-semver

Implements `semver.is_valid` and `semver.compare` for SemVer 2.0 versions, including optional `v` prefixes,
prerelease identifiers, and build metadata. Build metadata is ignored for comparison. Numeric core components and
numeric prerelease identifiers are compared as arbitrary precision integers.

Both builtins require string operands. `semver.is_valid` returns false for malformed versions. `semver.compare`
returns -1, 0, or 1 and reports an evaluation builtin error for malformed version text.
