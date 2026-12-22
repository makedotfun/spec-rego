# L081-semver: Semantic versions

`semver.is_valid(s)` accepts OPA v1.23.0's optional lowercase `v`, three decimal components
in the non-negative int64 range and optional prerelease and build suffixes. A suffix is a
dot-separated list of nonempty ASCII alphanumeric or hyphen identifiers. Leading zeros are
forbidden in the core and numeric prerelease fields, allowed in build metadata. A defined
non-string or malformed version yields `false`.

`semver.compare(a, b)` returns `-1`, `0` or `1`. It ignores the prefix and build metadata,
orders releases above their prereleases and compares prerelease fields from left to right.
Numeric fields precede text and compare numerically, text follows ASCII order, and a proper
prefix sorts first. Numeric prerelease fields above MaxInt64 compare as MaxInt64, following
OPA's ignored integer conversion error.

Both operand types are checked before either string is parsed. A wrong type or invalid version
leaves the comparison undefined, or raises `eval_type_error` or `eval_builtin_error`,
respectively, under strict builtin errors.
