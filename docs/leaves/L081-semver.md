# L081-semver

semver.is_valid and semver.compare, following OPA v1.23.0's internal/semver:
optional leading "v", int64 core identifiers without sign or leading zero,
dot-separated prerelease/metadata identifiers, SemVer section 11 precedence
with metadata ignored. is_valid never throws; compare throws OPA's operand
errors for non-strings and unparsable versions.
